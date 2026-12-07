"""Collect eligible messages from a homologation mailbox into a private SQLite spool."""

import argparse
from contextlib import closing
from email import policy
from email.parser import BytesHeaderParser
import hashlib
import imaplib
import json
import os
import re
import sqlite3
import ssl
import sys

START = "01-Jan-2026"
MAIL_HOST = "mail.mundonovotrading.com.br"
DOMAINS = {"icofgroup.com", "golden-agri.com"}
MAX_BYTES = 25 * 1024 * 1024
BATCH_SIZE = 100
HEADER_FIELDS = "FROM AUTHENTICATION-RESULTS"
MAX_HEADER_BYTES = 64 * 1024
SCHEMA = """
CREATE TABLE IF NOT EXISTS messages (
    source TEXT NOT NULL,
    uidvalidity INTEGER NOT NULL,
    uid INTEGER NOT NULL,
    status TEXT NOT NULL,
    sha256 TEXT REFERENCES originals(sha256),
    PRIMARY KEY (source, uidvalidity, uid)
);
CREATE TABLE IF NOT EXISTS originals (
    sha256 TEXT PRIMARY KEY,
    eml BLOB NOT NULL
);
"""


def response_ok(response):
    status, data = response
    if status != "OK":
        raise imaplib.IMAP4.error("IMAP command refused")
    return data


def trusted_sender(header_bytes, authserv):
    headers = BytesHeaderParser(policy=policy.default).parsebytes(header_bytes)
    sender = headers.get("From")
    if len(headers.get_all("From", [])) != 1 or sender.defects or len(sender.addresses) != 1:
        return False
    domain = sender.addresses[0].domain.lower()
    if domain not in DOMAINS:
        return False
    # Only trust the uppermost result stamped by the configured ingress. The
    # ingress must strip incoming Authentication-Results that claim its ID.
    result = headers.get("Authentication-Results")
    if not result:
        return False
    issuer, *clauses = str(result).split(";")
    if issuer.strip().lower() != authserv.lower():
        return False
    aligned = re.compile(r"\bdmarc\s*=\s*pass\b.*?\bheader\.from\s*=\s*"
                         + re.escape(domain) + r"(?=\s|$)", re.IGNORECASE)
    return any(clause.lstrip().lower().startswith("dmarc") and aligned.match(clause.lstrip())
               for clause in clauses)


def fetch_literal(client, uid, query):
    data = response_ok(client.uid("FETCH", str(uid), query))
    parts = [part for part in data if isinstance(part, tuple)]
    if not parts and all(part in (None, b"") for part in data):
        return None
    if len(parts) != 1:
        raise imaplib.IMAP4.error("Unexpected FETCH literal")
    # Some servers place UID/RFC822.SIZE after the literal.
    metadata = b" ".join(part[0] if isinstance(part, tuple) else part
                         for part in data if part is not None)
    identity = re.search(rb"\bUID ([0-9]+)\b", metadata, re.IGNORECASE)
    size = re.search(rb"\bRFC822\.SIZE ([0-9]+)\b", metadata, re.IGNORECASE)
    if not identity or int(identity[1]) != uid or not size:
        raise imaplib.IMAP4.error("Unexpected FETCH identity or size")
    return int(size[1]), parts[0][1]


def collect(client, db, source, folder, authserv, *, mailbox_open=False):
    db.executescript(SCHEMA)
    if not mailbox_open:
        response_ok(client.select(folder, readonly=True))
    _, validity_data = client.response("UIDVALIDITY")
    if not validity_data or not validity_data[-1] or not validity_data[-1].isdigit():
        raise imaplib.IMAP4.error("Missing UIDVALIDITY")
    validity = int(validity_data[-1])
    last_uid = db.execute(
        "SELECT COALESCE(MAX(uid),0) FROM messages WHERE source=? AND uidvalidity=?",
        (source, validity),
    ).fetchone()[0]
    data = response_ok(client.uid("SEARCH", None, "UID", f"{last_uid + 1}:*",
                                  "SINCE", START))
    uids = sorted({int(item) for item in (data[0] or b"").split() if int(item) > last_uid})
    counts = dict(collected=0, rejected_sender=0, oversized=0, gone=0, duplicate=0,
                  remaining=max(0, len(uids) - BATCH_SIZE))
    for uid in uids[:BATCH_SIZE]:
        status, digest, original = "gone", None, None
        header = fetch_literal(client, uid, f"(UID RFC822.SIZE BODY.PEEK[HEADER.FIELDS ({HEADER_FIELDS})]<0.{MAX_HEADER_BYTES}>)")
        if header:
            size, raw_headers = header
            if size > MAX_BYTES:
                status = "oversized"
            elif len(raw_headers) >= MAX_HEADER_BYTES or not trusted_sender(raw_headers, authserv):
                status = "rejected_sender"
            else:
                message = fetch_literal(client, uid, f"(UID RFC822.SIZE BODY.PEEK[]<0.{size + 1}>)")
                if message:
                    actual_size, original = message
                    if actual_size != size or len(original) != size:
                        raise imaplib.IMAP4.error("Message size changed or fetch was truncated")
                    digest = hashlib.sha256(original).hexdigest()
                    status = "collected"
        with db:
            if digest:
                result = db.execute("INSERT OR IGNORE INTO originals VALUES (?,?)", (digest, original))
                if result.rowcount == 0:
                    status = "duplicate"
            db.execute("INSERT INTO messages VALUES (?,?,?,?,?)", (source, validity, uid, status, digest))
        counts[status] += 1
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", default=":memory:", help="Private SQLite path, or :memory: for a smoke test")
    args = parser.parse_args()
    username = os.environ.get("IMAP_USERNAME", "")
    password = os.environ.get("IMAP_PASSWORD", "")
    authserv = os.environ.get("IMAP_AUTHSERV_ID", "")
    if not username or not password:
        parser.error("Configure IMAP_USERNAME e IMAP_PASSWORD no ambiente de homologação.")
    if authserv and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.-]*", authserv):
        parser.error("IMAP_AUTHSERV_ID inválido. Use somente o identificador confirmado pela TI.")
    if username.strip().casefold() == "igorregulatorio@mundonovotrading.com.br":
        parser.error("This collector requires a dedicated homologation mailbox")

    os.umask(0o077)
    tls = ssl.create_default_context()
    tls.minimum_version = ssl.TLSVersion.TLSv1_2
    etapa = "conexão TLS e inicialização IMAP"
    try:
        with imaplib.IMAP4_SSL(MAIL_HOST, 993, ssl_context=tls, timeout=20) as client:
            etapa = "autenticação IMAP"
            client.login(username, password)
            etapa = "abertura da INBOX em modo somente leitura"
            response_ok(client.select("INBOX", readonly=True))
            if authserv:
                etapa = "coleta e gravação temporária"
                with closing(sqlite3.connect(args.db)) as db:
                    db.execute("PRAGMA foreign_keys=ON")
                    source = json.dumps([MAIL_HOST, username, "INBOX"])
                    print(json.dumps(collect(client, db, source, "INBOX", authserv, mailbox_open=True), sort_keys=True))
            else:
                confirmation = "IMAP: login e abertura somente leitura confirmados."
                print(f"{confirmation} Coleta desativada: falta IMAP_AUTHSERV_ID.")
            etapa = "encerramento da sessão IMAP"
    except (OSError, imaplib.IMAP4.error, sqlite3.Error, ValueError) as error:
        print(f"Falha na etapa: {etapa} ({type(error).__name__}).", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
