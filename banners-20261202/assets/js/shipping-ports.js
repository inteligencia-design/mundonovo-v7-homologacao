const urls = [
  new URL('../../data/santos/', import.meta.url),
  new URL('https://raw.githubusercontent.com/inteligencia-design/mundonovo-v7-homologacao/main/banners-20261202/data/santos/'),
];
const notReported = 'Não informado';
const labels = ['Cattalini · Paranaguá', 'Porto de Santos'];
const locale = 'pt-BR';
const brasilia = 'America/Sao_Paulo';
const stampFormat = new Intl.DateTimeFormat(locale, { timeZone: brasilia, dateStyle: 'short', timeStyle: 'short' });
const numberFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
const shortDate = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', dateStyle: 'short' });
const shortTime = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', dateStyle: 'short', timeStyle: 'short' });
const sourceLabels = {
  'navios-esperados-carga': 'Esperados', 'navios-fundeados': 'Fundeados',
  'atracacoes-programadas': 'Programação', 'atracados-porto-terminais': 'Atracados',
};

function node(tag, text, parent) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (parent) parent.append(element);
  return element;
}

function localDate(value) {
  if (!value) return notReported;
  const [day, window] = value.split(' ');
  const hasTime = day.includes('T');
  const time = new Date(hasTime ? day + 'Z' : day + 'T00:00Z');
  if (!Number.isFinite(time.getTime())) return value;
  return hasTime ? shortTime.format(time) : [shortDate.format(time), window].filter(Boolean).join(' ');
}

async function latest(file, validate) {
  const results = await Promise.allSettled(urls.map(async root => {
    const url = new URL(file, root);
    url.searchParams.set('v', Date.now());
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw Error('Fonte indisponível');
    const data = await response.json();
    if (!Number.isFinite(Date.parse(data.updated_at)) || !validate(data)) throw Error('Fonte inválida');
    return data;
  }));
  return results.filter(result => result.status === 'fulfilled').map(result => result.value)
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))[0];
}

function collectDeadline(now) {
  // 10h58 e 15h40 UTC correspondem a 07h58 e 12h40 em Brasília.
  const anchor = new Date(now);
  for (const [hour, minute] of [[15, 40], [10, 58]]) {
    anchor.setUTCHours(hour, minute, 0, 0);
    if (now >= anchor.getTime() + 30 * 60 * 1000) return anchor.getTime();
  }
  anchor.setUTCDate(anchor.getUTCDate() - 1);
  anchor.setUTCHours(15, 40, 0, 0);
  return anchor.getTime();
}

const style = node('style', '', document.head);
style.textContent = `
  body[data-mn-port="santos"] > :not(#mn-port-switcher,#mn-santos,script,style) { display:none!important }
  #mn-port-switcher,#mn-santos { box-sizing:border-box; width:min(100%, 1500px); margin:10px auto;
    padding:12px; color:#fff; background:#080808ed; border:1px solid #806a32; border-radius:10px }
  #mn-port-switcher details { width:fit-content; max-width:100% }
  #mn-port-switcher summary { cursor:pointer; padding:8px; min-height:24px }
  #mn-port-switcher button,#mn-santos select { color:#fff; background:#191919; border:1px solid #806a32;
    border-radius:6px; padding:8px; touch-action:manipulation; font:inherit }
  #mn-port-switcher button:hover,#mn-port-switcher [aria-pressed="true"] { border-color:#d4af37 }
  #mn-port-switcher :focus-visible,#mn-santos :focus-visible { outline:2px solid #d4af37; outline-offset:2px }
  #mn-port-switcher .mn-port-options { display:flex; flex-wrap:wrap; gap:8px; padding:6px }
  #mn-santos label { display:inline-flex; align-items:center; flex-wrap:wrap; gap:8px; margin:0 12px 8px 0 }
  #mn-santos .mn-scale { border-top:1px solid #514523; padding:8px 0; font-variant-numeric:tabular-nums }
  #mn-santos .mn-scale summary { cursor:pointer; padding:4px; overflow-wrap:anywhere }
  #mn-santos .mn-scale-grid { display:inline-grid; vertical-align:top; width:calc(100% - 26px);
    grid-template-columns:repeat(auto-fit,minmax(min(100%,146px),1fr)); gap:6px 12px }
  #mn-santos .mn-scale-grid small,#mn-santos dt { display:block; color:#e0c773 }
  #mn-santos dl { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));
    gap:10px; margin:12px 20px }
  #mn-santos dd { margin:0; overflow-wrap:anywhere }
  #mn-santos .mn-source-list { margin:8px 20px; overflow-wrap:anywhere }
  #mn-santos a { color:#f5d773 }
  #mn-santos[hidden] { display:none!important }
`;

const switcher = node('section');
switcher.id = 'mn-port-switcher';
switcher.setAttribute('aria-label', 'Porto do line-up');
document.body.prepend(switcher);
const menu = node('details', '', switcher);
const summary = node('summary', labels[0], menu);
const options = node('div', '', menu);
options.className = 'mn-port-options';
const buttons = labels.map(label => {
  const button = node('button', label, options);
  button.type = 'button';
  return button;
});

const panel = node('section', '', document.body);
panel.id = 'mn-santos';
panel.hidden = true;
panel.setAttribute('aria-label', 'Line-up do Porto de Santos');
const stamp = node('p', '', panel);
stamp.setAttribute('role', 'status');
const filters = node('div', '', panel);
const productLabel = node('label', 'Mercadoria', filters);
const product = node('select', '', productLabel);
const operatorLabel = node('label', 'Terminal', filters);
const operator = node('select', '', operatorLabel);
for (const [label, control, id] of [
  [productLabel, product, 'mn-santos-product'],
  [operatorLabel, operator, 'mn-santos-terminal'],
]) {
  control.id = id;
  label.htmlFor = id;
  const name = label.firstChild.textContent;
  const caption = node('span', name);
  caption.id = id + '-label';
  label.firstChild.replaceWith(caption);
  control.setAttribute('aria-labelledby', caption.id);
}
const operation = node('select', '', node('label', 'Operação', filters));
operation.setAttribute('aria-label', 'Operação');
for (const value of ['', 'Descarga', 'Embarque']) operation.add(new Option(value || 'Todas', value));
const status = node('select', '', node('label', 'Status', filters));
status.setAttribute('aria-label', 'Status');
for (const value of ['', 'Esperado', 'Fundeado', 'Atracação programada', 'Atracado']) {
  status.add(new Option(value || 'Todos', value));
}
const body = node('div', '', panel);
body.setAttribute('aria-label', 'Programação dos navios');
const empty = node('p', '', panel);
empty.setAttribute('role', 'status');
for (const [value, label] of [
  ['', 'Todas'], ['Metanol', 'Metanol'], ['Palma e derivados', 'Palma e derivados'],
  ['Produto a confirmar', 'Produto a confirmar'], ['Outros granéis líquidos', 'Outros granéis líquidos'],
]) product.add(new Option(label, value));
for (const [value, label] of [['', 'Todos'], ['vopak', 'Vopak confirmada'], ['alamoa', 'Alemoa']]) {
  operator.add(new Option(label, value));
}

let snapshot;
let attempt;
let loading = false;
let unavailable = false;

function render() {
  body.replaceChildren();
  empty.textContent = '';
  if (!snapshot) {
    stamp.textContent = loading ? 'Consultando a programação…' : 'Programação indisponível. Tente reabrir Porto de Santos.';
    return;
  }
  const time = Date.parse(snapshot.updated_at);
  const stale = time < collectDeadline(Date.now()) || attempt?.ok === false && Date.parse(attempt.updated_at) > time;
  stamp.textContent = 'Última coleta: ' + stampFormat.format(time) + ' (Brasília)' +
    (stale ? ' · Atualização atrasada' : '') + (unavailable ? ' · Falha na consulta' : '');
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: brasilia, dateStyle: 'short' }).format(Date.now());
  if (snapshot.last_schedule_date && snapshot.last_schedule_date < today) {
    stamp.textContent += ' · A APS exibe programação de atracação até ' +
      localDate(snapshot.last_schedule_date) + '. As janelas atuais aguardam confirmação.';
  }
  const needsReview = item => ['Esperado', 'Atracação programada'].includes(item.status) &&
    Boolean((item.etb || item.eta) && (item.etb || item.eta).slice(0, 10) < today);
  const rows = snapshot.rows.filter(item => {
    if (product.value && product.value !== item.category) return false;
    if (operation.value && operation.value !== item.operation) return false;
    if (status.value && status.value !== item.status) return false;
    if (operator.value === 'vopak') return item.operator === 'Vopak confirmada';
    return operator.value !== 'alamoa' || /AL[AE]MOA|\bALA\.|VOPAK/i.test(item.terminal);
  }).sort((a, b) => Number(needsReview(a)) - Number(needsReview(b)));
  if (!rows.length) {
    empty.textContent = 'Nenhuma carga identificada nesta atualização';
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const item of rows) {
    const line = node('details', '', fragment);
    line.className = 'mn-scale';
    const summary = node('summary', '', line);
    const grid = node('span', '', summary);
    grid.className = 'mn-scale-grid';
    const generic = item.category === 'Produto a confirmar';
    const large = item.category === 'Metanol' && item.operation === 'Descarga' && item.unit === 't' &&
      snapshot.minimum_methanol_tonnes > 0 && item.quantity >= snapshot.minimum_methanol_tonnes;
    const quantity = Number.isFinite(item.quantity) ? numberFormat.format(item.quantity) + ' ' + item.unit : notReported;
    const terminal = item.operator || (/AL[AE]MOA|\bALA\./i.test(item.terminal) ? 'Operador a confirmar' : notReported);
    const values = [
      ['Navio', item.ship], ['Mercadoria', generic ? 'Produto a confirmar' : item.product],
      ['Quantidade / operação', [quantity, item.operation, large && 'Carga grande'].filter(Boolean).join(' · ')],
      ['Terminal / berço', item.terminal], ['Status', item.status + (needsReview(item) ? ' · Revisar previsão' : '')],
      ['ETA · chegada prevista', localDate(item.eta)], ['ETB · janela de atracação', localDate(item.etb)],
    ];
    for (const [label, value] of values) {
      const field = node('span', '', grid);
      node('small', label, field);
      node('span', value || notReported, field);
    }
    const detailList = node('dl', '', line);
    for (const [label, value] of [
      ['Mercadoria declarada', item.product], ['Operador', terminal], ['Agência marítima', item.agency],
      ['IMO', item.imo], ['DUV', item.duv], ['Viagem', item.voyage],
      ['ATA · chegada informada no fundeio', localDate(item.arrival)],
      ['ATB · atracação efetiva', localDate(item.atb)], ['ETS · janela de saída', localDate(item.ets)],
      ['ATD · saída efetiva', localDate(item.atd)], ['NOR · aviso de prontidão', item.nor],
      ['Início da descarga', localDate(item.unloading_start)], ['Término da descarga', localDate(item.unloading_end)],
      ['Liberação para retirada', localDate(item.release_eta)],
    ]) {
      const field = node('div', '', detailList);
      node('dt', label, field);
      node('dd', value || notReported, field);
    }
    const sources = node('div', '', line);
    sources.className = 'mn-source-list';
    node('strong', 'Fontes consultadas', sources);
    const used = new Set();
    for (const source of item.sources) {
      const url = new URL(source.url);
      if (url.origin !== 'https://www.portodesantos.com.br') continue;
      const key = JSON.stringify(source);
      if (used.has(key)) continue;
      used.add(key);
      const label = sourceLabels[url.pathname.split('/').filter(Boolean).at(-1)];
      const detail = node('div', '', sources);
      const link = node('a', label || 'APS', detail);
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const observations = [
        source.terminal, source.status, source.event,
        source.eta && 'ETA ' + localDate(source.eta),
        source.arrival && 'Chegada informada ' + localDate(source.arrival),
        source.etb && 'ETB ' + localDate(source.etb),
        source.ets && 'ETS ' + localDate(source.ets),
      ].filter(Boolean);
      if (observations.length) detail.append(' · ' + observations.join(' · '));
    }
  }
  body.replaceChildren(fragment);
}

async function refresh() {
  if (loading) return;
  loading = true;
  render();
  const [data, lastAttempt] = await Promise.all([
    latest('current.json', value => Array.isArray(value.rows) && value.rows.every(item =>
      typeof item?.ship === 'string' && typeof item.product === 'string' && Array.isArray(item.sources))),
    latest('attempt.json', value => typeof value.ok === 'boolean'),
  ]);
  unavailable = !data;
  if (data && (!snapshot || Date.parse(data.updated_at) >= Date.parse(snapshot.updated_at))) snapshot = data;
  if (lastAttempt && (!attempt || Date.parse(lastAttempt.updated_at) >= Date.parse(attempt.updated_at))) {
    attempt = lastAttempt;
  }
  loading = false;
  render();
}

function selectPort(index) {
  const santos = index === 1;
  document.body.dataset.mnPort = santos ? 'santos' : 'cattalini';
  panel.hidden = !santos;
  summary.textContent = labels[index];
  summary.setAttribute('aria-label', labels[index] + ' · Selecionar porto');
  buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  menu.open = false;
  if (santos) refresh();
}

buttons.forEach((button, index) => button.addEventListener('click', () => {
  selectPort(index);
  summary.focus();
}));
menu.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.open) {
    menu.open = false;
    summary.focus();
  }
});
filters.addEventListener('change', render);
document.addEventListener('visibilitychange', () => {
  if (!panel.hidden && !document.hidden) refresh();
});
setInterval(() => {
  if (!panel.hidden && !document.hidden) refresh();
}, 5 * 60 * 1000);
selectPort(0);
