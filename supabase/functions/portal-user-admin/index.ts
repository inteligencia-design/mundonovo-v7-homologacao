import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const expected = "https://egemeguxeotigugdovgo.supabase.co";
const modules = [
  {
    "id": "quotes",
    "label": "Mercado de Commodities"
  },
  {
    "id": "supply",
    "label": "Oferta e Demanda"
  },
  {
    "id": "news",
    "label": "Notícias e Acontecimentos"
  },
  {
    "id": "intelligence",
    "label": "Dinâmica de Mercado"
  },
  {
    "id": "calculator",
    "label": "Cotações"
  },
  {
    "id": "stocks",
    "label": "Overview"
  },
  {
    "id": "shipping",
    "label": "Line Up"
  },
  {
    "id": "refineries",
    "label": "Refinárias"
  },
  {
    "id": "contracts",
    "label": "Contratos"
  },
  {
    "id": "products",
    "label": "Outros Produtos"
  },
  {
    "id": "curve",
    "label": "Curva Mensal"
  },
  {
    "id": "comex",
    "label": "Mundo Comex"
  },
  {
    "id": "portfolio",
    "label": "Portifólio dos Clientes"
  }
];
const allowed = new Set(modules.map(module => module.id));
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const headers = {
  "Access-Control-Allow-Origin": "https://inteligencia-design.github.io",
  "Access-Control-Allow-Methods": "OPTIONS, POST",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};
const json = (status, data) => Response.json(data, { status, headers });
const fail = (status, message) => json(status, { message });

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return fail(405, "Método não permitido.");
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (url !== expected || !key) return fail(503, "Ambiente de homologação indisponível.");

  try {
    const token = request.headers.get("Authorization")?.match(/^Bearer ([\w.-]+)$/)?.[1];
    if (!token || token.length > 8192) return fail(401, "Entre novamente.");
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const identity = await db.auth.getUser(token);
    if (identity.error || !identity.data.user) return fail(401, "Entre novamente.");

    // getUser authenticates the exact token before these claims are read.
    const encoded = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(encoded));
    if (claims.sub !== identity.data.user.id || !uuid.test(claims.session_id || ""))
      return fail(401, "Sessão inválida.");
    if (claims.aal !== "aal2") return fail(403, "Confirme o código do autenticador.");
    const caller = { p_user: identity.data.user.id, p_session: claims.session_id };
    const access = await db.rpc("portal_staging_access", caller);
    if (access.error) return fail(503, "Não foi possível verificar seu acesso.");
    if (!access.data) return fail(403, "Sessão ou acesso revogado.");

    const raw = await request.text();
    if (raw.length > 16384) return fail(413, "Solicitação muito grande.");
    let body;
    try { body = JSON.parse(raw); } catch { return fail(400, "Solicitação inválida."); }
    if (!body || typeof body !== "object") return fail(400, "Solicitação inválida.");
    if (body.action === "portal-access") return json(200, { ...access.data, moduleCatalog: modules });
    if (body.action === "module-access") {
      if (!allowed.has(body.module)) return fail(404, "Módulo desconhecido.");
      return access.data.modules.includes(body.module) ? json(200, { allowed: true }) : fail(403, "Acesso ao módulo negado.");
    }
    if (!access.data.admin) return fail(403, "Acesso restrito a administradores.");
    if (body.action === "user-admin-list") {
      const result = await db.rpc("portal_staging_users", caller);
      if (result.error) return fail(503, "Não foi possível consultar os usuários.");
      if (result.data === null) return fail(403, "Acesso administrativo revogado.");
      return json(200, { users: result.data, modules });
    }
    const editing = body.action === "user-admin-update";
    const deleting = body.action === "user-admin-delete";
    const blocking = body.action === "user-admin-block";
    if (!editing && !deleting && !blocking) return fail(404, "Operação desconhecida.");
    if (body.issuer !== "contracts" || typeof body.userId !== "string" || !uuid.test(body.userId) ||
        typeof body.revision !== "string" || !/^\d{1,18}$/.test(body.revision))
      return fail(400, "Identificação ou versão inválida.");
    if ((deleting || blocking) && body.confirm !== true) return fail(400, "Confirme a operação.");
    if (editing && (!Array.isArray(body.modules) || body.modules.length > allowed.size ||
        body.modules.some((id: unknown) => typeof id !== "string" || !allowed.has(id))))
      return fail(400, "Lista de permissões inválida.");

    const result = await db.rpc("portal_staging_change", {
      ...caller, p_target: body.userId, p_revision: body.revision,
      p_modules: editing ? [...new Set(body.modules)].sort() : [],
      p_operation: editing ? "update" : "block",
    });
    if (result.error) return fail(503, "Não foi possível salvar a alteração.");
    if (result.data === "forbidden") return fail(403, "Acesso administrativo revogado.");
    if (result.data === "protected") return fail(403, "Contas administrativas estão protegidas contra bloqueio e exclusão.");
    if (result.data === "missing") return fail(404, "Usuário não encontrado.");
    if (result.data === "conflict") return fail(409, "A lista mudou. Consulte novamente antes de salvar.");
    if (result.data !== "ok") return fail(400, "Operação inválida.");
    if (deleting) {
      const deleted = await db.auth.admin.deleteUser(body.userId, true);
      if (deleted.error) return fail(503, "O acesso foi bloqueado. Consulte novamente para repetir a exclusão.");
    }
    return json(200, { ok: true });
  } catch {
    return fail(503, "Serviço temporariamente indisponível.");
  }
});
