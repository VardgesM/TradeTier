/*
 * Reads text off a picture. Runs in a hidden frame of the extension: a content script can't start
 * the worker itself. Everything is local, the picture never leaves the browser.
 * ← { id, lang: 'en' | 'ru', blob } on the port given by the first message   → { id, lines: [[text, tone]], head: [text] } or { id, error }
 */
import { header, tones, unframe } from './tone.mjs';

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
  const d = g.getImageData(0, 0, c.width, c.height), p = d.data, colours = { data: p.slice(), width: c.width };
  const grey = new Uint8Array(p.length / 4);
  for (let i = 0; i < grey.length; i++) grey[i] = 255 - Math.max(p[i * 4], p[i * 4 + 1], p[i * 4 + 2]);
  unframe(grey, c.width, c.height);
  for (let i = 0; i < grey.length; i++) p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = grey[i];
  g.putImageData(d, 0, 0);
  return { picture: await c.convertToBlob({ type: 'image/png' }), colours };
}

let queue = Promise.resolve();
const read = (m, port) => { queue = queue.then(async () => {
  clearTimeout(timer);
  try {
    const { picture, colours } = await prepare(m.blob), w = await engine(LANG[m.lang] || 'eng');
    const { blocks } = (await w.recognize(picture, {}, { text: true, blocks: true })).data;
    const lines = (blocks || []).flatMap((b) => b.paragraphs.flatMap((x) => x.lines))
      .map(({ text, bbox: b }) => ({ text: text.trim(), box: [b.x0, b.y0, b.x1, b.y1] }));
    const tone = tones(colours, lines.map((l) => l.box)), height = colours.data.length / 4 / colours.width;
    const head = lines.length ? (await w.recognize(picture, { rectangle: header(colours.width, height, lines) })).data.text.split('\n') : [];
    port.postMessage({ id: m.id, lines: lines.map((l, i) => [l.text, tone[i]]), head });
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
