/* chrome.storage.local, shared by all four trade addresses. Nothing leaves the browser. */
import { emptyStore } from './model.mjs';

const api = (typeof browser !== 'undefined' ? browser : chrome).storage;
const KEY = 'tradetier';
const UI_KEY = 'tradetier-ui';

export async function load() {
  const v = (await api.local.get(KEY))[KEY];
  return { ...emptyStore(), ...v };
}

// Read-modify-write, one at a time, so quick actions and other tabs don't lose changes.
let queue = Promise.resolve();
export function update(fn) {
  const step = async () => {
    const data = await load();
    const result = fn(data);
    await api.local.set({ [KEY]: data });
    return result;
  };
  const run = queue.then(() => (navigator.locks ? navigator.locks.request('tradetier-store', step) : step()));
  queue = run.catch(() => {});
  return run;
}

export async function loadUi() { return { open: false, tab: 'bookmarks', ...(await api.local.get(UI_KEY))[UI_KEY] }; }
export const saveUi = (ui) => api.local.set({ [UI_KEY]: ui });
// An item on its way to the tab that is being opened for it.
const ITEM_KEY = 'tradetier-similar';
export const passItem = (search, item) => api.local.set({ [ITEM_KEY]: { search, item } });
export async function takeItem(search) {
  const v = (await api.local.get(ITEM_KEY))[ITEM_KEY];
  if (!v || v.search !== search) return null;
  await api.local.remove(ITEM_KEY);
  return v.item;
}
export function onChange(fn) {
  api.onChanged.addListener((changes, area) => { if (area === 'local' && changes[KEY]) fn(); });
}
