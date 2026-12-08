const asset = filename => new URL('./ocr/' + filename, import.meta.url).href;
let library;

function loadTesseract() {
  library ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = asset('tesseract.min.js');
    script.onload = () => {
      script.remove();
      if (window.Tesseract?.createWorker) resolve(window.Tesseract);
      else reject(new Error('Não foi possível carregar o OCR.'));
    };
    script.onerror = () => {
      script.remove();
      reject(new Error('Não foi possível carregar o OCR.'));
    };
    document.head.append(script);
  }).catch(error => {
    library = undefined;
    throw error;
  });
  return library;
}

export async function recognize(image, onProgress) {
  const {createWorker} = await loadTesseract();
  const worker = await createWorker('por', 1, {
    workerPath: asset('worker.min.js'),
    workerBlobURL: false,
    corePath: asset('tesseract-core-lstm.wasm.js'),
    langPath: asset('languages'),
    cacheMethod: 'none',
    logger: data => {
      if (data.status === 'recognizing text') onProgress(Math.round(data.progress * 100));
    },
  });
  try {
    const {data} = await worker.recognize(image);
    return {text: data.text, confidence: Math.round(data.confidence)};
  } finally {
    await worker.terminate();
  }
}

export async function preparePhoto(file) {
  const bitmap = await createImageBitmap(file, {imageOrientation: 'from-image'});
  try {
    const size = Math.min(1, 2100 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * size));
    canvas.height = Math.max(1, Math.round(bitmap.height * size));
    const context = canvas.getContext('2d', {willReadFrequently: true});
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < image.data.length; index += 4) {
      const luminance = 0.299 * image.data[index] + 0.587 * image.data[index + 1] + 0.114 * image.data[index + 2];
      const contrast = Math.min(255, Math.max(0, (luminance - 128) * 1.15 + 128));
      image.data[index] = contrast;
      image.data[index + 1] = contrast;
      image.data[index + 2] = contrast;
    }
    context.putImageData(image, 0, 0);
    return canvas;
  } finally {
    bitmap.close();
  }
}
