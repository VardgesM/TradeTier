/* The page's side of ocr.mjs: opens the hidden frame on first use. */
const RT = (typeof browser !== 'undefined' ? browser : chrome).runtime;
const TIMEOUT = 45_000;
let link = null, last = 0;

const open = () => new Promise((resolve, reject) => {
  const frame = document.createElement('iframe');
  frame.src = RT.getURL('src/ocr/ocr.html');
  frame.style.display = 'none';
  frame.setAttribute('aria-hidden', 'true');
  const wait = new Map(), { port1, port2 } = new MessageChannel();
  const fail = setTimeout(() => { frame.remove(); reject(new Error('OCR frame did not start')); }, 10_000);
  port1.onmessage = ({ data }) => {
    if (data.ready) { clearTimeout(fail); resolve({ port: port1, wait }); return; }
    const w = wait.get(data.id);
    wait.delete(data.id);
    if (data.error) w?.reject(new Error(data.error)); else w?.resolve({ lines: data.lines, head: data.head });
  };
  frame.addEventListener('load', () => frame.contentWindow.postMessage('tradetier-ocr', new URL(frame.src).origin, [port2]), { once: true });
  document.documentElement.append(frame);
});

export async function readPicture(blob, lang) {
  link ||= open().catch((e) => { link = null; throw e; });
  const { port, wait } = await link, id = ++last;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { wait.delete(id); reject(new Error('OCR timed out')); }, TIMEOUT);
    const done = (f) => (v) => { clearTimeout(timer); f(v); };
    wait.set(id, { resolve: done(resolve), reject: done(reject) });
    port.postMessage({ id, lang, blob });
  });
}
