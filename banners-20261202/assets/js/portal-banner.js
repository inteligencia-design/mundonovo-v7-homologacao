(() => {
  const script = document.currentScript;
  const root = new URL(script.dataset.mnRoot || '../../', script.src || document.baseURI);
  const home = new URL('portal-v7.html', root);
  const manifest = {
    quotes: ['MERCADO DE COMMODITIES', 'Preços e históricos de commodities, câmbio e petróleo.'],
    supply: ['OFERTA E DEMANDA GLOBAL', 'Malásia, Indonésia, China, Índia, produção, consumo e óleos concorrentes.', '#executive-section-2 > .exec18-hero'],
    news: ['NOTÍCIAS E ACONTECIMENTOS', 'Notícias globais e atualizações do setor.', '#news-section > .exec18-hero'],
    intelligence: ['DINÂMICA DE MERCADO', 'Câmbio, oferta asiática e custos de importação.', '#executive-section-4 > .exec18-hero'],
    calculator: ['COTAÇÕES', 'Simulação de preços, custos e margens.', '.pricing-hero'],
    stocks: ['OVERVIEW', 'Índices e desempenho dos mercados globais.', 'header.hero'],
    shipping: ['LINE UP', 'Navios, cargas e atracações na Cattalini.', '.logistics-hero'],
    refineries: ['REFINÁRIAS', 'Plantas, certificados e logística marítima.', '.logistics-hero'],
    contracts: ['CENTRAL DE CONTRATOS', 'Assinaturas eletrônicas e documentos.', '.contracts-hero'],
    products: ['OUTROS PRODUTOS | PNEUS DA CHINA', 'Catálogos, fabricantes, referências FOB e simulação de importação.', 'header'],
    curve: ['CURVA MENSAL', 'Planejamento comercial, projeção de preços e rentabilidade dos óleos vegetais.', '.curve-hero'],
    comex: ['MUNDO COMEX', 'Comércio exterior e commodities.', '#mnModuleBanner'],
    portfolio: ['PORTFÓLIO DOS CLIENTES', 'Portfólio e oportunidades comerciais.', '#mnModuleBanner'],
    commercial: ['INTELIGÊNCIA COMERCIAL', 'Portfólio, histórico de compras e oportunidades de novos produtos', '#mn-commercial > .mn-top']
  };
  const screen = script.dataset.mnScreen;
  if (!screen) {
    window.mnPortalBannerCopy = manifest;
    return;
  }

  function link(label, className) {
    const anchor = document.createElement('a');
    anchor.href = home.href;
    anchor.target = '_top';
    anchor.className = className;
    anchor.textContent = label;
    return anchor;
  }

  function mount(banner, label, description) {
    const title = banner?.querySelector('h1,h2');
    if (!title || banner.querySelector('.mn-portal-brand')) return;
    const brand = document.createElement('div');
    brand.className = 'mn-portal-brand';
    const logo = link('', 'mn-portal-logo');
    logo.setAttribute('aria-label', 'Mundo Novo Trade — Central de Inteligência');
    const image = document.createElement('img');
    image.src = script.dataset.mnLogo || new URL('assets/mundonovo-trade-logo-oficial.svg', root).href;
    image.alt = 'Mundo Novo Trade';
    logo.append(image);
    const divider = document.createElement('span');
    divider.className = 'mn-portal-divider';
    divider.setAttribute('aria-hidden', 'true');
    const copy = document.createElement('div');
    copy.className = 'mn-portal-copy';
    const subtitle = document.createElement('p');
    subtitle.textContent = description;
    if (label) title.textContent = label;
    const back = link('← CENTRAL DE INTELIGÊNCIA', 'mn-portal-return');
    const curveBack = banner.querySelector('.curve-back');
    if (curveBack) banner.after(curveBack);
    if (screen === 'commercial') {
      banner.replaceChildren();
    } else {
      for (const node of banner.querySelectorAll(':scope > .exec18-kicker, :scope > .pricing-kicker, :scope > .kicker, :scope > .eyebrow, :scope > .curve-kicker, :scope > .portal-card-icon, :scope > .portal-card-num, :scope > .portal-card-description, :scope > small')) node.remove();
      for (const node of banner.querySelectorAll(':scope > a')) {
        if (/CENTRAL DE INTELIGÊNCIA|VOLTAR AO PORTAL/i.test(node.textContent)) node.remove();
      }
      if (screen === 'curve') banner.querySelector(':scope > p')?.remove();
    }
    copy.append(title, subtitle, back);
    brand.append(logo, divider, copy);
    banner.prepend(brand);
    banner.classList.add('mn-portal-banner');
    return subtitle;
  }

  const [label, description, selector] = manifest[screen];
  const mountPage = () => mount(document.querySelector(selector), label, description);
  if (screen === 'commercial') document.addEventListener('mn:commercial-ready', mountPage, {once: true});
  mountPage();

  if (screen === 'contracts') {
    const header = document.getElementById('moduleHeader');
    const title = header?.querySelector('#moduleTitle');
    if (!title) return;
    const subtitle = mount(header, null, '');
    const moduleBack = header.querySelector('#moduleBack');
    if (moduleBack) {
      header.after(moduleBack);
      const syncBack = () => { moduleBack.hidden = header.hidden; };
      syncBack();
      new MutationObserver(syncBack).observe(header, {attributes: true, attributeFilter: ['hidden']});
    }
    const descriptions = new Map([...document.querySelectorAll('.workspace-card')].map(card => [
      card.querySelector('.workspace-card-title')?.textContent.trim(),
      card.querySelector('.workspace-card-description')?.textContent.trim()
    ]));
    const update = () => { subtitle.textContent = descriptions.get(title.textContent.trim()) || ''; };
    if (!subtitle) return;
    update();
    new MutationObserver(update).observe(title, {childList: true, characterData: true, subtree: true});
  }
})();
