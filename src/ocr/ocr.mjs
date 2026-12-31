/*
 * Reads text off a picture. Runs in a hidden frame of the extension: a content script can't start
 * the worker itself. Everything is local, the picture never leaves the browser.
 * ← { id, lang: 'en' | 'ru', blob } on the port given by the first message   → { id, text } or { id, error }
 */
const HERE = new URL('../../assets/ocr/', location.href).href;
const LANG = { en: 'eng', ru: 'rus' };
const IDLE = 90_000; // the engine holds ~100 MB, so it is dropped when unused
let worker = null, lang = null, timer = 0;

async function engine(next) {
  if (!worker) {
    worker = await Tesseract.createWorker(next, 1, {
      workerPath: `${HERE}worker.min.js`, corePath: `${HERE}tesseract-core-simd-lstm.wasm.js`, langPath: HERE.slice(0, -1),
      workerBlobURL: false, gzip: false, cacheMethod: 'none',
    });
  } else if (lang !== next) await worker.reinitialize(next, 1);
  lang = next;
  await worker.setParameters({ tessedit_pageseg_mode: '6' }); // one block of text
  return worker;
}

// Item text is coloured on black. The brightest channel, inverted, gives dark text on white.
// Small text is read much better enlarged.
async function prepare(blob) {
  const img = await createImageBitmap(blob);
  const k = Math.max(1, Math.min(3, 1800 / img.width));
  const c = new OffscreenCanvas(Math.round(img.width * k), Math.round(img.height * k)), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = 255 - Math.max(p[i], p[i + 1], p[i + 2]);
  g.putImageData(d, 0, 0);
  return c.convertToBlob({ type: 'image/png' });
}

let queue = Promise.resolve();
const read = (m, port) => { queue = queue.then(async () => {
  clearTimeout(timer);
  try {
    const picture = await prepare(m.blob), w = await engine(LANG[m.lang] || 'eng');
    port.postMessage({ id: m.id, text: (await w.recognize(picture)).data.text });
  } catch (e) {
    worker?.terminate(); worker = null;
    port.postMessage({ id: m.id, error: String(e?.message || e) });
  }
  timer = setTimeout(() => { worker?.terminate(); worker = null; }, IDLE);
}); };

addEventListener('message', (e) => {
  const port = e.ports[0];
  if (e.source !== parent || !port) return;
  port.onmessage = (m) => read(m.data, port);
  port.postMessage({ ready: true });
});
