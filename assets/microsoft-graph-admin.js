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
        daily_source_missing: 'O lançamento de teste anterior não está confirmado.',
        daily_source_changed: 'Os dados de teste mudaram. Nenhuma aba existente foi sobrescrita.',
        daily_source_invalid: 'Dados de teste incompatíveis com o modelo.',
        daily_existing_conflict: 'A aba diária existente difere do modelo esperado. Nenhuma sobrescrita realizada.',
        daily_readback_failed: 'O Excel não confirmou o modelo e as fórmulas.',
        sync_persistence_pending: 'A persistência no OneDrive ainda não foi confirmada.',
        sync_workbook_busy: 'Outra gravação está em andamento. Consulte novamente.',
        template_saved_test_missing: 'O lançamento de homologação ainda não está confirmado.',
        template_duplicate_failed: 'Não foi possível confirmar a proteção contra duplicidades.',
        template_read_failed: 'Não foi possível ler o modelo original da cópia.',
        template_address_mismatch: 'As células não coincidem com o modelo esperado.',
        template_value_mismatch: 'Os preços ou os cálculos não coincidem com o teste aprovado.',
        quote_date_mismatch: 'A data da aba não corresponde ao teste.',
        prior_date_unconfirmed: 'A data de referência anterior não foi reconhecida.',
        prior_price_month_mismatch: 'O mês do preço anterior não coincide com a entrega.',
        delivery_not_unique: 'O mês/ano de entrega não foi localizado de forma única.',
        prior_price_row_mismatch: 'As posições do mês anterior e atual não coincidem.',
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
    button('Testar modelo diário do Excel', async () => {
      const r = await request('daily-model-test');
      show(r.ok && r.verified ? (r.duplicate_prevented ? 'Modelo diário já confirmado. Nenhuma aba duplicada. ' : 'Modelo diário confirmado. ') + r.worksheet + ' • ' + r.prices_verified + ' preços e ' + r.formulas_verified + ' fórmulas verificados.' : 'Modelo diário não confirmado.');
    }),
    button('Validar modelo original e duplicidades', async () => {
      const r = await request('original-template-test');
      show(r.ok && r.verified && r.duplicate_prevented ? 'Modelo de teste e duplicidades validados • '+r.cells.join(', ')+' • '+r.formulas_verified+' fórmulas • Aba comercial da cópia: '+(r.original_block ? 'gravação bloqueada ('+r.original_block+')' : 'mapeamento confirmado '+r.original_cells.join(', '))+'. Nenhum preço comercial alterado.' : 'Validação não confirmada.');
    }),
    status, link
  );
  mountOfferSaveForm(panel, request);
  host.append(panel);
  show('Consulte o estado da integração para começar.');
  return panel;
}

function mountOfferSaveForm(host, request) {
  const months=['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const box=document.createElement('section');box.id='mn-offer-save';
  const heading=document.createElement('h2');heading.textContent='Sugestão de Oferta de Preços — Homologação';
  const note=document.createElement('p');note.textContent='Informe o ano de entrega e os preços de teste. O salvamento registra os valores no Supabase e atualiza uma aba HOM exclusiva na cópia do Excel. Nenhuma aba comercial é alterada.';
  const form=document.createElement('form');form.style.cssText='border:0;padding:0;margin:0;background:transparent';
  const make=(tag,label)=>{const wrap=document.createElement('label');wrap.textContent=label;const node=document.createElement(tag);node.style.cssText='display:block;width:100%;max-width:100%;box-sizing:border-box;margin-top:4px;padding:8px;background:#24211b;color:#f5f1e8;border:1px solid #b99544;border-radius:6px;font:inherit';wrap.append(node);form.append(wrap);return node;};
  const date=make('input','Data do lançamento');date.type='date';date.required=true;
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());date.value=today;date.min='2026-06-01';date.max=today;
  const product=make('select','Produto');
  for(const [value,label] of [['RBDPO','RBDPOIL'],['RBDPS','RBDPS'],['RBDPKS','RBDPKS']])product.add(new Option(label,value));
  const year=make('select','Ano da entrega');year.required=true;
  function years(){year.replaceChildren(new Option('Selecione o ano',''));const y=Number(date.value.slice(0,4));if(Number.isInteger(y)&&y>=2026)for(let i=y;i<=y+2;i++)year.add(new Option(String(i),String(i)));}
  years();
  const help=document.createElement('p');help.textContent='RBDOKI permanece bloqueado até confirmação comercial da equivalência com RBDPKO. Use apenas valores de teste.';
  const load=document.createElement('button');load.type='button';load.textContent='Carregar lançamento';
  const grid=document.createElement('div');grid.style.cssText='overflow-x:auto;margin:12px 0';
  const table=document.createElement('table');table.style.cssText='width:100%;border-collapse:collapse;min-width:300px';
  const head=table.createTHead().insertRow();for(const label of ['Entrega','ICOF','Golden Agri']){const th=document.createElement('th');th.scope='col';th.textContent=label;th.style.cssText='text-align:left;padding:6px';head.append(th);}
  const tbody=table.createTBody(),inputs=[];
  months.forEach(m=>{const tr=tbody.insertRow();const h=document.createElement('th');h.scope='row';h.textContent=m;h.style.cssText='text-align:left;padding:6px';tr.append(h);const row=[];for(const supplier of ['ICOF','Golden Agri']){const td=tr.insertCell();td.style.padding='3px';const input=document.createElement('input');input.type='text';input.inputMode='decimal';input.maxLength=18;input.placeholder='—';input.setAttribute('aria-label',supplier+' '+m);input.style.cssText='width:100%;min-width:70px;box-sizing:border-box;margin:0';input.disabled=true;td.append(input);row.push(input);}inputs.push(row);});
  grid.append(table);
  const save=document.createElement('button');save.type='submit';save.textContent='Salvar preços do dia — homologação';save.disabled=true;
  const status=document.createElement('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.style.overflowWrap='anywhere';
  form.append(help,load,grid,save,status);box.append(heading,note,form);host.append(box);
  let context=null,revision=0,busy=false;
  const report=msg=>{status.textContent=msg;};
  const key=()=>({date:date.value,product:product.value,delivery_year:Number(year.value)});
  const selected=()=>JSON.stringify(key());
  const enable=()=>{date.disabled=product.disabled=year.disabled=load.disabled=busy;save.disabled=busy||context===null||context!==selected();for(const i of inputs.flat())i.disabled=save.disabled;};
  const invalidate=()=>{context=null;revision=0;for(const i of inputs.flat())i.value='';report('Selecione a data, o produto e o ano de entrega. Depois carregue o lançamento.');enable();};
  date.addEventListener('change',()=>{years();invalidate();});product.addEventListener('change',invalidate);year.addEventListener('change',invalidate);
  const describe=e=>({offer_invalid:'Confira a data, o ano e os valores informados.',offer_revision_conflict:'Outro salvamento alterou o lançamento. Carregue novamente antes de editar.',sync_job_busy:'Este lançamento está em processamento. Carregue novamente para consultar.',admin_mfa_required:'Acesso restrito a administrador com MFA.'}[e?.code]||'Não foi possível confirmar a operação. Carregue o lançamento antes de tentar novamente.');
  load.onclick=async()=>{if(busy||!form.reportValidity())return;busy=true;context=null;enable();report('Carregando dados no Supabase…');try{
    const k=key();const r=await request('offer-load',k);
    if(!r.ok||!Array.isArray(r.prices)||r.prices.length!==12)throw Error('Dados inválidos');
    inputs.forEach((row,i)=>row.forEach((input,j)=>{const n=r.prices[i]?.[j];input.value=typeof n==='number'?String(n).replace('.',','):'';}));
    revision=r.revision;context=JSON.stringify(k);
    report(r.status==='verified'?'Lançamento carregado e sincronizado: '+r.worksheet:r.status==='failed'?'Lançamento salvo; sincronização pendente. Salve novamente para reprocessar.':r.status==='processing'?'Lançamento em processamento. Consulte novamente se necessário.':'Lançamento carregado. Informe os preços de teste e salve.');
  }catch(e){report(describe(e));}finally{busy=false;enable();}};
  form.onsubmit=async event=>{event.preventDefault();if(busy||context!==selected()||!form.reportValidity())return;
    const prices=[];let any=false;
    for(const row of inputs){const p=[];for(const input of row){const raw=input.value.trim();if(!raw){p.push(null);continue;}const n=Number(raw.replace(',','.'));if(!/^\d+(?:[,.]\d{1,4})?$/.test(raw)||!Number.isFinite(n)||n<=0||n>1e9){report('Informe preços positivos com até quatro casas decimais.');input.focus();return;}p.push(n);any=true;}prices.push(p);}
    if(!any){report('Informe pelo menos um preço de teste.');return;}
    busy=true;enable();report('Salvando no Supabase e sincronizando com o Excel…');
    try{const r=await request('offer-save',{...key(),prices,revision});if(!r.saved)throw Error('Gravação não confirmada');revision=r.revision;report(r.synced?(r.duplicate_prevented?'Lançamento já sincronizado. Nenhuma duplicidade criada: ':'Preços salvos e confirmados no Excel: ')+r.worksheet:'Preços salvos no Supabase. Excel pendente ('+String(r.sync_error||'não confirmado')+'). Salve novamente para reprocessar.');}
    catch(e){context=null;report(describe(e));}finally{busy=false;enable();}
  };
  invalidate();
}
