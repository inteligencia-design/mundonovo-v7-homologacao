import imaplib
import socket
import sqlite3
import threading
import unittest

from collect_homolog_imap import collect, trusted_sender

AUTH = "mx.test.invalid"
GOOD = (b"From: Supplier <test@icofgroup.com>\r\n"
        b"Authentication-Results: mx.test.invalid; dmarc=pass header.from=icofgroup.com\r\n\r\n")
BAD = GOOD.replace(b"header.from=icofgroup.com", b"header.from=unrelated.invalid")
ORIGINAL = GOOD + b"Documento sintetico de homologacao\r\n"
HEADER_QUERY = "(UID RFC822.SIZE BODY.PEEK[HEADER.FIELDS (FROM AUTHENTICATION-RESULTS)]<0.65536>)"


class WireFixture:
    def __init__(self, exchanges):
        self.listener = socket.socket()
        self.listener.bind(("127.0.0.1", 0))
        self.listener.listen()
        self.exchanges = exchanges
        self.error = None
        self.thread = threading.Thread(target=self.serve, daemon=True)

    def serve(self):
        try:
            conn, _ = self.listener.accept()
            with conn, conn.makefile("rb") as reader:
                conn.settimeout(4)
                conn.sendall(b"* OK synthetic mailbox\r\n")
                for expected, reply in self.exchanges:
                    line = reader.readline().rstrip(b"\r\n")
                    tag, _, command = line.partition(b" ")
                    if command != expected:
                        raise AssertionError(f"expected {expected!r}, got {command!r}")
                    conn.sendall(reply.replace(b"@TAG@", tag))
        except Exception as error:
            self.error = error

    def __enter__(self):
        self.thread.start()
        return self.listener.getsockname()[1]

    def __exit__(self, *_):
        self.thread.join(5)
        self.listener.close()
        if self.error:
            raise self.error
        if self.thread.is_alive():
            raise AssertionError("fixture did not terminate")


def literal(number, uid, field, payload, size=None):
    if size is None:
        size = len(ORIGINAL)
    return (f"* {number} FETCH ({field} {{{len(payload)}}}\r\n".encode()
            + payload + f" UID {uid} RFC822.SIZE {size})\r\n@TAG@ OK FETCH\r\n".encode())


def cycle(first, search, fetches, validity=22):
    return [
        (b"EXAMINE INBOX", f"* 3 EXISTS\r\n* OK [UIDVALIDITY {validity}] epoch\r\n@TAG@ OK [READ-ONLY] EXAMINE\r\n".encode()),
        (f"UID SEARCH UID {first}:* SINCE 01-Jan-2026".encode(), f"* SEARCH {search}\r\n@TAG@ OK SEARCH\r\n".encode()),
        *fetches,
    ]


def header(uid, payload, size=None):
    return (f"UID FETCH {uid} {HEADER_QUERY}".encode(),
            literal(uid, uid, "BODY[HEADER.FIELDS (FROM AUTHENTICATION-RESULTS)]<0>", payload, size))


def original(uid, payload=ORIGINAL):
    return (f"UID FETCH {uid} (UID RFC822.SIZE BODY.PEEK[]<0.{len(ORIGINAL) + 1}>)".encode(),
            literal(uid, uid, "BODY[]<0>", payload))


class CollectorTest(unittest.TestCase):
    def run_session(self, db, exchanges, error=False):
        setup = [(b"CAPABILITY", b"* CAPABILITY IMAP4rev1\r\n@TAG@ OK CAPABILITY\r\n"),
                 (b'LOGIN fake "test-only"', b"@TAG@ OK LOGIN\r\n")]
        logout = [(b"LOGOUT", b"* BYE synthetic mailbox\r\n@TAG@ OK LOGOUT\r\n")]
        with WireFixture(setup + exchanges + logout) as port:
            with imaplib.IMAP4("127.0.0.1", port, timeout=4) as client:
                client.login("fake", "test-only")
                if error:
                    with self.assertRaises(imaplib.IMAP4.error):
                        collect(client, db, "test", "INBOX", AUTH)
                    return None
                return collect(client, db, "test", "INBOX", AUTH)

    def test_history_dedup_sender_size_and_resume(self):
        with sqlite3.connect(":memory:") as db:
            first = self.run_session(db, cycle(1, "4 2 1 3", [
                header(1, GOOD), original(1), header(2, BAD), header(3, GOOD),
                original(3), header(4, GOOD, size=26 * 1024 * 1024),
            ]))
            self.assertEqual(first, dict(collected=1, rejected_sender=1, oversized=1,
                                         gone=0, duplicate=1, remaining=0))
            self.assertEqual(db.execute("SELECT eml FROM originals").fetchall(), [(ORIGINAL,)])
            self.assertEqual(self.run_session(db, cycle(5, "4", []))["collected"], 0)
            self.assertEqual(self.run_session(db, cycle(1, "1", [
                header(1, GOOD), original(1),
            ], validity=23))["duplicate"], 1)

    def test_truncated_message_retried_without_losing_progress(self):
        with sqlite3.connect(":memory:") as db:
            self.run_session(db, cycle(1, "1 2", [
                header(1, GOOD), original(1), header(2, GOOD), original(2, b"short"),
            ]), error=True)
            self.assertEqual(db.execute("SELECT uid FROM messages").fetchall(), [(1,)])
            resumed = self.run_session(db, cycle(2, "2", [header(2, GOOD), original(2)]))
            self.assertEqual(resumed["duplicate"], 1)

    def test_sender_requires_exact_domain_and_trusted_first_result(self):
        self.assertTrue(trusted_sender(GOOD, AUTH))
        self.assertFalse(trusted_sender(GOOD.replace(b"test@icofgroup.com", b"test@icofgroup.com.invalid"), AUTH))
        self.assertFalse(trusted_sender(b"Authentication-Results: untrusted.invalid; none\r\n" + GOOD, AUTH))
        self.assertFalse(trusted_sender(b"From: test@icofgroup.com\r\n\r\n", AUTH))
        self.assertFalse(trusted_sender(b"\r\n", AUTH))


if __name__ == "__main__":
    unittest.main()
