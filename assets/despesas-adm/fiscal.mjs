const fiscalModels = new Map([
  ['55', 'NF-e'], ['65', 'NFC-e'], ['57', 'CT-e'], ['67', 'CT-e OS'],
]);
const states = new Set('11 12 13 14 15 16 17 21 22 23 24 25 26 27 28 29 31 32 33 35 41 42 43 50 51 52 53'.split(' '));

export function isCnpj(value) {
  const cnpj = value.toUpperCase().replace(/[.\/\s-]/g, '');
  if (!/^[A-Z0-9]{12}\d{2}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false;
  for (const length of [12, 13]) {
    let sum = 0;
    for (let i = 0; i < length; i++) {
      sum += (cnpj.charCodeAt(i) - 48) * (2 + ((length - 1 - i) % 8));
    }
    const remainder = sum % 11;
    if (Number(cnpj[length]) !== (remainder < 2 ? 0 : 11 - remainder)) return false;
  }
  return true;
}

export function readKey(value) {
  const key = value.trim().toUpperCase().replace(/\s/g, '');
  if (!/^\d{6}[A-Z0-9]{12}\d{26}$/.test(key) || !states.has(key.slice(0, 2))) return null;
  const model = fiscalModels.get(key.slice(20, 22));
  const month = Number(key.slice(4, 6));
  if (!model || month < 1 || month > 12) return null;
  let sum = 0;
  for (let i = 0; i < 43; i++) {
    sum += (key.charCodeAt(i) - 48) * (2 + ((42 - i) % 8));
  }
  const remainder = 11 - (sum % 11);
  if (Number(key[43]) !== (remainder >= 10 ? 0 : remainder)) return null;
  return {key, model, cnpj: key.slice(6, 20)};
}

export function decodeFiscalText(text) {
  const direct = readKey(text);
  if (direct) return direct;
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  // Only extract data from recognized fiscal hosts. Never open or fetch the URL.
  const host = url.hostname.toLowerCase();
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      !['fazenda.gov.br', 'fazenda.pr.gov.br', 'www.fazenda.pr.gov.br', 'receita.fazenda.gov.br', 'nfe.fazenda.gov.br', 'sped.fazenda.pr.gov.br'].includes(host)) return null;
  for (const [name, value] of url.searchParams) {
    if (!['p', 'chave', 'chnfe', 'chcte'].includes(name.toLowerCase())) continue;
    const result = readKey(value.split('|')[0]);
    if (result) return result;
  }
  return null;
}

const direct = (node, tag) => Array.from(node?.children ?? []).find(child => child.localName === tag);
const get = (node, tag) => direct(node, tag)?.textContent.trim() ?? '';

export function parseFiscalXml(source) {
  if (/<!DOCTYPE/i.test(source)) throw new Error('XML com declaração de tipo não aceito.');
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  const root = doc.documentElement;
  if (root.localName === 'parsererror' || doc.getElementsByTagName('parsererror').length) {
    throw new Error('XML inválido. Selecione o arquivo fiscal original.');
  }
  const fiscal = direct(root, 'NFe') ?? direct(root, 'CTe') ?? root;
  if (!['NFe', 'CTe', 'CTeOS'].includes(fiscal.localName)) {
    throw new Error('Use um XML de NF-e, NFC-e ou CT-e.');
  }
  const info = direct(fiscal, 'infNFe') ?? direct(fiscal, 'infCte');
  const key = readKey((info?.getAttribute('Id') ?? '').replace(/^(NFe|CTe)/, ''));
  const emitter = direct(info, 'emit');
  const id = get(emitter, 'CNPJ').toUpperCase();
  const model = get(direct(info, 'ide'), 'mod');
  if (!key || (id && id !== key.cnpj) || (model && model !== key.key.slice(20, 22))) {
    throw new Error('Chave ou emitente inconsistente no XML. Confira o documento.');
  }
  const issued = get(direct(info, 'ide'), 'dhEmi') || get(direct(info, 'ide'), 'dEmi');
  const total = get(direct(direct(info, 'total'), 'ICMSTot'), 'vNF') || get(direct(info, 'vPrest'), 'vTPrest');
  const items = Array.from(info.children)
    .filter(node => node.localName === 'det')
    .map(node => direct(node, 'prod'))
    .filter(Boolean)
    .map(node => [get(node, 'xProd'), get(node, 'qCom'), get(node, 'vUnCom')]);
  return {
    fiscal: key,
    fields: {
      supplier: get(emitter, 'xNome').slice(0, 160),
      cnpj: id || key.cnpj,
      issued: /^\d{4}-\d{2}-\d{2}(T|$)/.test(issued) ? issued.slice(0, 10) : '',
      total: /^\d{1,13}(\.\d{1,2})?$/.test(total) ? total : '',
    },
    items,
  };
}
