// Administrative controls only. Authentication and authorization remain with the existing portal.
export function mountGraphPanel(host, request) {
  host.querySelector('#mn-graph-panel')?.remove();
  const panel = document.createElement('section');
  panel.id = 'mn-graph-panel';
  const h = document.createElement('h2');
  h.textContent = 'Integração Microsoft OneDrive';
  const note = document.createElement('p');
  note.textContent = 'Homologação • Autorize a conta Microsoft e teste exclusivamente a planilha de cópia.';
  const status = document.createElement('p');
  status.setAttribute('role','status');
  status.setAttribute('aria-live','polite');
  const link = document.createElement('a');
  link.hidden = true;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = 'Abrir autorização oficial da Microsoft ↗';
  const buttons = [];
  const show = t => { status.textContent = t; };
  const hideLink = () => { link.hidden = true; link.removeAttribute('href'); };
  let busy = false;
  async function perform(fn) {
    if (busy) return;
    busy = true;
    buttons.forEach(b => b.disabled = true);
    show('Consultando servidor…');
    try { await fn(); } catch (e) {
      const messages = {
        configuration_pending: 'Credencial do aplicativo ainda indisponível no servidor.',
        connection_required: 'A conta Microsoft ainda não foi autorizada.',
        reauthorization_required: 'A Microsoft solicita nova autorização.',
        admin_mfa_required: 'Acesso restrito ao administrador com MFA.',
        authentication_required: 'Entre novamente na central.',
        invalid_session: 'Entre novamente na central.',
        workbook_access_failed: 'A Microsoft não autorizou a leitura da cópia.',
        test_sheet_conflict: 'A aba de teste está em conflito. Nenhuma aba existente foi sobrescrita.',
        write_verification_failed: 'O conteúdo de teste não foi confirmado. A aba existente não foi sobrescrita.',
        test_sheet_lookup_failed: 'Não foi possível consultar a aba de teste.',
        test_sheet_create_failed: 'Não foi possível criar a aba de teste.',
        test_write_failed: 'A Microsoft recusou a gravação de teste.',
        connection_changed_retry: 'A conexão mudou. Consulte o estado e tente novamente.'
      };
      show(messages[e?.code] || 'Não foi possível concluir. Consulte os registros de homologação.');
    } finally { busy = false; buttons.forEach(b => b.disabled = false); }
  }
  function button(label, fn) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', () => perform(fn));
    buttons.push(b);
    return b;
  }
  async function refreshStatus() {
    const r = await request('status');
    show('Credencial: ' + (r.configured ? 'cadastrada' : 'pendente') + ' • Microsoft: ' + (r.connected ? 'autorizada' : 'pendente') + (r.connected_at ? ' • Última autorização: ' + new Date(r.connected_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : ''));
  }
  panel.append(h, note,
    button('Consultar estado', refreshStatus),
    button('Conectar / reconectar Microsoft', async () => {
      hideLink();
      const r = await request('start');
      const u = new URL(r.authorization_url);
      if (u.origin !== 'https://login.microsoftonline.com' || !/^\/[0-9a-f-]{36}\/oauth2\/v2\.0\/authorize$/i.test(u.pathname)) throw Error('Destino inválido');
      link.href = u.href;
      link.hidden = false;
      show('Abra o link oficial abaixo em até 10 minutos. Depois retorne e consulte o estado.');
    }),
    button('Testar leitura do Excel', async () => {
      const r = await request('test');
      show(r.ok === true ? 'Leitura confirmada. Abas nesta página: ' + String(r.worksheets_in_page ?? 'não informado') : 'Leitura não confirmada.');
    }),
    button('Testar escrita no Excel', async () => {
      const r = await request('test-write');
      show(r.ok === true && r.write_verified === true ? 'Escrita e releitura confirmadas: ' + r.worksheet + ' • ' + r.range : 'Escrita não confirmada.');
    }),
    status, link
  );
  host.append(panel);
  show('Consulte o estado da integração para começar.');
  return panel;
}
