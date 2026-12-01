'use strict';

function initPalmBrief() {
  const brief = document.getElementById('palmBrief');
  const date = new Intl.DateTimeFormat('pt-BR', {timeZone: 'America/Sao_Paulo'});
  const number = new Intl.NumberFormat('pt-BR', {maximumFractionDigits: 1});
  const feeds = 'https://raw.githubusercontent.com/inteligencia-design/Mundonovo/main/data/';
  function add(parent, tag, label) {
    const el = document.createElement(tag);
    el.textContent = label;
    parent.append(el);
    return el;
  }
  function link(parent, label, href) {
    if (!href || !/^https:\/\//i.test(href)) return add(parent, 'span', label);
    const el = add(parent, 'a', label);
    el.href = href;
    el.target = '_blank';
    el.rel = 'noopener noreferrer';
  }
  function balance(section, data) {
    const years = Object.keys(data.years).sort();
    const year = years.at(-1);
    for (const [product, countries] of Object.entries(data.years[year])) {
      const name = product === 'palma' ? 'Óleo de palma' : 'Óleo de palmiste';
      const leaders = Object.entries(countries).filter(([country]) => country !== 'Other')
        .sort((a, b) => b[1].production - a[1].production).slice(0, 3);
      add(section, 'h4', name + ' · ano comercial ' + year + '/' + String(Number(year) + 1).slice(-2));
      const list = add(section, 'ul', '');
      for (const [country, row] of leaders) {
        add(list, 'li', country + ' · produção ' + number.format(row.production) +
          ' · consumo interno ' + number.format(row.consumption) + ' · estoque final ' +
          number.format(row.stocks) + ' · referência ' + row.release);
      }
      const values = years.map(y => {
        const rows = Object.values(data.years[y][product]);
        const total = key => number.format(rows.reduce((v, row) => v + row[key], 0));
        return y + ' · ' + [total('production'), total('consumption'), total('stocks')].join(' / ');
      });
      add(section, 'p', 'Soma das áreas cobertas pelo USDA, incluindo “Other”. Produção / consumo interno / estoque final em mil t: ' + values.join(' | '));
    }
    add(section, 'p', 'Os três maiores produtores são classificados pela produção estimada. Os anos comerciais variam por país. O USDA pode revisar estimativas. A cobertura por óleo inclui suas frações.');
    link(section, 'USDA Foreign Agricultural Service · arquivo PSD Oilseeds', data.source);
  }
  function settlement(section, data) {
    const latest = data.latest;
    const price = latest?.selected?.settlement_myr_per_tonne;
    if (!Number.isFinite(price)) throw Error('Cotação indisponível');
    add(section, 'p', 'FCPO · ' + number.format(price) + ' MYR/t · ajuste de ' + latest.date +
      ' · vencimento ' + latest.selected.contract_month + ' · contrato de maior volume.');
    add(section, 'p', 'O futuro de óleo de palma bruto é uma referência de mercado. Os indicadores do recorte brasileiro mostram o FOB e a paridade CIF observada na importação. O cálculo em reais requer PTAX para todos os meses do recorte. Tributos, armazenagem e transporte interno dependem da operação.');
    link(section, 'Bursa Malaysia Derivatives · boletim de ajuste', latest.source_url);
  }
  function news(section, data) {
    add(section, 'p', 'Coleta de manchetes em ' + date.format(new Date(data.updated_at_utc)) + ' · Google News RSS.');
    const items = data.news.filter(item => /palm oil|palm kernel|óleo de palma|palmiste|minyak sawit/i.test(item.title_original + ' ' + item.title_pt))
      .sort((a, b) => b.published_at.localeCompare(a.published_at)).slice(0, 4);
    if (!items.length) add(section, 'p', 'Nenhuma manchete sobre palma nesta coleta.');
    const list = add(section, 'ul', '');
    for (const item of items) {
      const li = add(list, 'li', date.format(new Date(item.published_at)) + ' · ' + item.source + ' · ');
      link(li, item.title_original, item.url);
    }
  }
  const sections = [
    ['palmBalance', 'Produção, consumo e estoques', './data/palm-balance.json', balance],
    ['palmFutures', 'Bolsa e referência de paridade', feeds + 'cpo-history.json', settlement],
    ['palmNews', 'Notícias sobre palma', feeds + 'market-news.json', news]
  ];
  let loading;
  brief.addEventListener('toggle', () => {
    if (!brief.open || loading) return;
    document.getElementById('palmBriefDate').textContent = 'Consulta em ' + date.format(new Date()) + ' · cada fonte informa seu período.';
    loading = Promise.all(sections.map(async ([id, title, url, renderSection]) => {
      const section = document.getElementById(id);
      add(section, 'h3', title);
      try {
        const response = await fetch(url, {signal: AbortSignal.timeout(12000)});
        if (!response.ok) throw Error('HTTP ' + response.status);
        renderSection(section, await response.json());
      } catch {
        add(section, 'p', 'Fonte indisponível nesta consulta.');
      }
    }));
  });
  document.getElementById('palmDownload').onclick = async () => {
    await loading;
    const rows = [brief.innerText.replace('Baixar relatório do dia', '').trim(),
      document.getElementById('macroTitle').textContent, document.getElementById('macroConclusion').textContent,
      ...Array.from(brief.querySelectorAll('a'), a => a.textContent + ' — ' + a.href)];
    const url = URL.createObjectURL(new Blob([rows.join('\n\n')], {type: 'text/plain;charset=utf-8'}));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mundo-comex-' + date.format(new Date()).split('/').reverse().join('-') + '.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
}
