// Administrative controls only. Authentication and authorization remain with the existing portal.
export function mountGraphPanel(host, request) {
  host.querySelector('#mn-graph-panel')?.remove();
  const panel = document.createElement('section');
  panel.id = 'mn-graph-panel';
  const h = document.createElement('h2');
  h.textContent = 'Integração Microsoft OneDrive';
  const note = document.createElement('p');
  note.textContent = 'Homologação • Testes somente na planilha de cópia. A simulação usa preços fictícios na aba TESTE-INTEGRACAO.';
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
        sync_job_unavailable: 'Não foi possível registrar o teste no Supabase.',
        sync_job_busy: 'Já existe um teste em processamento.',
        sync_session_failed: 'Não foi possível abrir a sessão de edição do Excel.',
        sync_test_sheet_missing: 'A aba exclusiva TESTE-INTEGRACAO não foi localizada. Nenhuma aba comercial foi alterada.',
        sync_layout_unavailable: 'Não foi possível conferir a estrutura e as fórmulas da aba de teste.',
        sync_layout_conflict: 'A estrutura ou a data da aba de teste não corresponde ao modelo esperado.',
        sync_delivery_ambiguous: 'O mês de entrega não foi localizado de forma única.',
        sync_test_cell_conflict: 'O preço de teste ou a fórmula existente não corresponde ao esperado. Gravação bloqueada.',
        sync_write_failed: 'A Microsoft não confirmou todas as gravações. Consulte o registro de teste.',
        sync_readback_failed: 'A confirmação dos preços de teste ficou pendente.',
        sync_formula_mismatch: 'Foi detectada divergência nas fórmulas. Não libere a produção.',
        sync_session_close_failed: 'Não foi possível confirmar o fechamento da sessão de edição.',
        sync_graph_unavailable: 'Comunicação de teste indisponível.',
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
    button('Simular salvamento dos preços', async () => {
      const r = await request('test-offer-sync');
      show(r.ok && r.verified && r.formulas_preserved ? (r.duplicate_prevented ? 'Teste já confirmado. Duplicidade impedida. ' : 'Sincronização de teste confirmada. ') + r.worksheet + ' • ' + r.cells.join(', ') + ' • Fórmulas preservadas.' : 'Sincronização não confirmada.');
    }),
    status, link
  );
  host.append(panel);
  show('Consulte o estado da integração para começar.');
  return panel;
}
