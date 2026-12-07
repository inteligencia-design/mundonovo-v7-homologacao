import {decodeFiscalText, isCnpj, parseFiscalXml, readKey} from './fiscal.mjs';

const endpoint = 'https://hdsjwbgnlfqgnlidthrc.supabase.co/functions/v1/portal-v7';
const sessionKey = 'mundonovo.v7.homologacao.session';
const token = localStorage.getItem(sessionKey);
const byId = id => document.getElementById(id);
const preview = byId('preview');
const start = byId('start');
const stop = byId('stop');
const keyInput = byId('access-key');
const fields = [...document.querySelectorAll('[data-field]')];
const actionButtons = ['start', 'photo', 'image', 'xml'].map(byId);
let readerPromise;
let currentScan;
let busy = false;
let dirty = false;
let acceptedKey;
const cnpjInput = fields.find(field => field.name === 'cnpj');

function say(id, text, error = false) {
  const status = byId(id);
  status.textContent = text;
  status.dataset.error = String(error);
}

function returnToLogin() {
  sessionStorage.setItem('mn.v7.return', 'expenses');
  location.replace('./index.html?next=portal-v7.html');
}

async function validateSession() {
  if (!token || localStorage.getItem(sessionKey) !== token) {
    returnToLogin();
    return;
  }
  try {
    const response = await fetch(endpoint, {
      method: 'POST', cache: 'no-store',
      headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
      body: JSON.stringify({action: 'validate', screen: 'expenses'}),
    });
    if (response.status === 401 && localStorage.getItem(sessionKey) === token) {
      localStorage.removeItem(sessionKey);
      returnToLogin();
      return;
    }
    if (response.status !== 204 || localStorage.getItem(sessionKey) !== token) {
      throw new Error('Sessão indisponível');
    }
    byId('workspace').hidden = false;
    byId('session-status').hidden = true;
  } catch {
    stopCamera();
    byId('workspace').hidden = true;
    byId('session-status').hidden = false;
    say('session-status', 'Não foi possível validar sua sessão. Atualize a página para tentar novamente.', true);
  }
}

function newReader() {
  readerPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('./zxing-browser-0.2.1.min.js', import.meta.url);
    script.onload = () => {
      script.remove();
      if (window.ZXingBrowser?.BrowserMultiFormatReader) resolve(window.ZXingBrowser.BrowserMultiFormatReader);
      else reject(new Error('Leitor indisponível'));
    };
    script.onerror = () => {
      script.remove();
      reject(new Error('Leitor indisponível'));
    };
    document.head.append(script);
  }).catch(error => {
    readerPromise = undefined;
    throw error;
  });
  return readerPromise.then(Reader => new Reader());
}

function noteConflict(label, current, candidate, source) {
  const panel = byId('conflicts');
  const entry = document.createElement('li');
  entry.textContent = [label, 'em conferência ' + current, source + ' ' + candidate].join(' · ');
  const list = panel.querySelector('ul');
  if ([...list.children].some(item => item.textContent === entry.textContent)) return;
  list.append(entry);
  panel.hidden = false;
  panel.open = true;
}

function offerField(name, value, source) {
  if (!value) return;
  const field = fields.find(input => input.name === name);
  if (field.value && field.value !== value) {
    noteConflict(field.parentElement.firstChild.textContent, field.value, value, source);
    return;
  }
  if (!field.value) {
    field.value = value;
    field.nextElementSibling.textContent = 'Origem · ' + source;
    dirty = true;
  }
}

function offerKey(fiscal, source) {
  if ((acceptedKey && acceptedKey !== fiscal.key) ||
      (keyInput.value.trim() && readKey(keyInput.value)?.key !== fiscal.key)) {
    noteConflict('Chave de acesso', acceptedKey || keyInput.value, fiscal.key, source);
    return false;
  }
  keyInput.value = fiscal.key;
  acceptedKey = fiscal.key;
  dirty = true;
  offerField('cnpj', fiscal.cnpj, source);
  say('key-status', fiscal.model + ' · Chave válida · Origem: ' + source);
  return true;
}

function stopCamera() {
  const scan = currentScan;
  currentScan = undefined;
  scan?.controls?.stop();
  scan?.stream?.getTracks().forEach(track => track.stop());
  preview.srcObject = null;
  preview.hidden = true;
  stop.hidden = true;
  start.disabled = busy;
}

start.addEventListener('click', async () => {
  if (busy || currentScan) return;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    say('scan-status', 'Câmera indisponível. Importe uma imagem ou informe a chave.', true);
    return;
  }
  const scan = {};
  currentScan = scan;
  start.disabled = true;
  stop.hidden = false;
  stop.focus();
  say('scan-status', 'Preparando câmera…');
  try {
    const reader = await newReader();
    if (currentScan !== scan) return;
    const stream = await navigator.mediaDevices.getUserMedia({audio: false, video: {facingMode: {ideal: 'environment'}}});
    if (currentScan !== scan) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    scan.stream = stream;
    preview.hidden = false;
    say('scan-status', 'Aponte a câmera para o código fiscal.');
    const controls = await reader.decodeFromStream(stream, preview, (result, _error, activeControls) => {
      if (!result || currentScan !== scan) return;
      const fiscal = decodeFiscalText(result.getText());
      if (!fiscal) {
        say('scan-status', 'Código lido sem chave fiscal reconhecida. Aponte para outro código ou digite a chave.', true);
        return;
      }
      scan.controls = activeControls;
      stopCamera();
      const accepted = offerKey(fiscal, 'Câmera');
      say('scan-status', accepted ? 'Chave fiscal capturada.' : 'Chave divergente. Confira antes de usar.');
      keyInput.focus();
    });
    if (currentScan === scan) scan.controls = controls;
    else controls.stop();
  } catch (error) {
    if (currentScan !== scan) return;
    stopCamera();
    start.focus();
    const message = {
      NotAllowedError: 'Permissão de câmera negada.',
      NotFoundError: 'Nenhuma câmera encontrada.',
      NotReadableError: 'Câmera ocupada ou indisponível.',
    }[error.name] ?? 'Não foi possível iniciar o leitor.';
    say('scan-status', message + ' Importe uma imagem ou informe a chave.', true);
  }
});

stop.addEventListener('click', () => {
  stopCamera();
  start.focus();
  say('scan-status', 'Câmera encerrada.');
});

async function readImage(file) {
  const reader = await newReader();
  const url = URL.createObjectURL(file);
  try {
    const result = await reader.decodeFromImageUrl(url);
    const fiscal = decodeFiscalText(result.getText());
    if (!fiscal) throw new Error('Código lido sem chave fiscal reconhecida.');
    return offerKey(fiscal, 'Imagem') ? 'Chave fiscal extraída da imagem.' : 'Chave divergente. Confira antes de usar.';
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function readXml(file) {
  const data = parseFiscalXml(await file.text());
  if (!offerKey(data.fiscal, 'XML')) return 'XML com chave divergente. Confira o documento.';
  for (const [name, value] of Object.entries(data.fields)) offerField(name, value, 'XML');
  const rows = data.items.map(item => {
    const row = document.createElement('tr');
    for (const value of item) row.insertCell().textContent = value;
    return row;
  });
  byId('items').querySelector('tbody').replaceChildren(...rows);
  byId('items').hidden = !rows.length;
  return 'XML lido. Confira os dados e a situação fiscal do documento.';
}

for (const [id, read, limit] of [['image', readImage, 15], ['photo', readImage, 15], ['xml', readXml, 5]]) {
  const input = byId(id + '-file');
  byId(id).addEventListener('click', () => {
    stopCamera();
    input.click();
  });
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file || busy) return;
    if (file.size > limit * 1024 * 1024) {
      say('scan-status', 'Selecione um arquivo de até ' + limit + ' MB.', true);
      return;
    }
    busy = true;
    actionButtons.forEach(button => { button.disabled = true; });
    say('scan-status', 'Lendo arquivo…');
    try {
      say('scan-status', await read(file));
    } catch (error) {
      const message = id === 'xml' ? error.message : 'Não foi possível obter uma chave fiscal da imagem.';
      say('scan-status', message + ' Digite a chave ou importe outro arquivo.', true);
    } finally {
      busy = false;
      actionButtons.forEach(button => { button.disabled = false; });
    }
  });
}

function confirmKey() {
  const fiscal = readKey(keyInput.value);
  if (fiscal) {
    if (!offerKey(fiscal, 'Digitação')) {
      say('key-status', 'A conferência já contém outra chave. Limpe os dados para iniciar uma nova.', true);
    }
  }
  else {
    say('key-status', 'Chave inválida. Confira os 44 caracteres e o dígito verificador.', true);
    keyInput.focus();
  }
}
byId('check').addEventListener('click', confirmKey);
keyInput.addEventListener('keydown', event => {
  if (event.key === 'Enter') confirmKey();
});
keyInput.addEventListener('input', () => {
  dirty = true;
  say('key-status', '');
});
for (const field of fields) {
  field.addEventListener('input', () => {
    dirty = true;
    field.nextElementSibling.textContent = field.value ? 'Origem · Preenchimento manual' : '';
  });
}
cnpjInput.addEventListener('blur', () => {
  if (cnpjInput.value && !cnpjInput.hasAttribute('aria-invalid') && !isCnpj(cnpjInput.value)) {
    cnpjInput.setAttribute('aria-invalid', 'true');
    cnpjInput.nextElementSibling.textContent += ' · CNPJ inválido. Confira os dígitos.';
  } else if (!cnpjInput.value || isCnpj(cnpjInput.value)) cnpjInput.removeAttribute('aria-invalid');
});
cnpjInput.addEventListener('input', () => cnpjInput.removeAttribute('aria-invalid'));

byId('reset').addEventListener('click', () => {
  if (busy || (dirty && !window.confirm('Limpar os dados em conferência?'))) return;
  stopCamera();
  acceptedKey = undefined;
  keyInput.value = '';
  for (const field of fields) {
    field.value = '';
    field.nextElementSibling.textContent = '';
  }
  cnpjInput.removeAttribute('aria-invalid');
  byId('items').querySelector('tbody').replaceChildren();
  byId('items').hidden = true;
  const conflicts = byId('conflicts');
  conflicts.querySelector('ul').replaceChildren();
  conflicts.hidden = true;
  conflicts.open = false;
  dirty = false;
  say('key-status', '');
  say('scan-status', 'Conferência limpa. Você pode ler outro documento.');
  start.focus();
});

function checkUnload(event) {
  if (!dirty) return;
  event.preventDefault();
  event.returnValue = '';
}
window.addEventListener('beforeunload', checkUnload);
window.addEventListener('pagehide', stopCamera);
window.addEventListener('pageshow', event => {
  if (event.persisted) validateSession();
});
window.addEventListener('storage', event => {
  if (event.key === sessionKey && event.newValue !== token) {
    stopCamera();
    byId('workspace').hidden = true;
    dirty = false;
    returnToLogin();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && currentScan) {
    stopCamera();
    say('scan-status', 'Câmera encerrada.');
  }
});
validateSession();
