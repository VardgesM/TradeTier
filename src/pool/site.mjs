/* Operates the site's own dropdowns, so the search stays an ordinary site search. */
import { norm, typesOfCategory } from '../content/detect.mjs';
import { readTitle, setNativeValue } from '../content/rows.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) {
  for (const end = Date.now() + ms; ;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(25);
  }
}
const type = (input, text) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, text);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const options = (sel) => [...sel.querySelectorAll('.multiselect__element .multiselect__option:not(.multiselect__option--group)')];
const labelOf = (o) => norm([...o.childNodes].filter((n) => !n.classList?.contains('mutate-type')).map((n) => n.textContent).join(' '));

async function choose(sel, query, pick) {
  const input = sel.querySelector('input');
  input.focus();
  if (query) type(input, query);
  const opt = await until(() => pick(options(sel)));
  if (opt) opt.click();
  else if (query) type(input, '');
  input.blur();
  return !!opt;
}

export function openFilters() {
  if (document.querySelector('.toggle-search-btn .collapsed')) document.querySelector('.toggle-search-btn').click();
}

const statRows = () => [...document.querySelectorAll('.filter.full-span')]
  .filter((r) => r.querySelector('input.minmax') && r.querySelector('.filter-title .mutate-type'));
const keyOf = (r) => { const t = readTitle(r.querySelector('.filter-title')); return `${t.type}|${norm(t.text)}`; };
export const filterKey = (kind, text) => `${kind === 'd' ? 'desecrated' : 'explicit'}|${norm(text)}`;
export const presentKeys = () => new Set(statRows().map(keyOf));

function fill(row, value, inverted) {
  const [min, max] = row.querySelectorAll('input.minmax');
  const [box, other] = inverted ? [max, min] : [min, max];
  if (other?.value) setNativeValue(other, '');
  if (box) setNativeValue(box, value ?? '');
}

// Adds the stat (or reuses its row) and fills the number. → false if the site doesn't offer it.
export async function addStat({ text, kind, pos, value, inverted }) {
  openFilters();
  const key = filterKey(kind, text);
  const old = statRows().find((r) => keyOf(r) === key);
  if (old) { fill(old, value, inverted); return true; }
  const sel = await until(() => document.querySelector('.filter-select-mutate'));
  if (!sel) return false;
  const cls = `mutate-type-${kind === 'd' ? 'desecrated' : 'explicit'}`, want = norm(text);
  const before = new Set(statRows());
  const ok = await choose(sel, text, (list) => {
    const same = list.filter((o) => o.querySelector(`.${cls}`) && labelOf(o) === want);
    return same[pos] || null; // `pos` tells apart filters with identical wording
  });
  if (!ok) return false;
  const row = await until(() => statRows().find((r) => !before.has(r) && keyOf(r) === key));
  if (row && value != null) fill(row, value, inverted);
  return !!row;
}

export async function setBase(name) {
  const sel = document.querySelector('.multiselect.search-select');
  return !!sel && choose(sel, name, (list) => list.find((o) => labelOf(o) === norm(name)));
}

// The site drops the picked item when its text is erased while the list is open.
export async function clearItem() {
  const sel = document.querySelector('.multiselect.search-select');
  if (!sel?.classList.contains('modified')) return true;
  const input = sel.querySelector('input');
  input.focus();
  await until(() => input.value, 500); // the site puts the item's name here on opening
  type(input, '');
  const ok = await until(() => !sel.classList.contains('modified'), 1000);
  input.blur();
  return !!ok;
}

// The category list is the one whose options are item categories, whatever the language.
export async function setCategory(cls) {
  openFilters();
  const exact = (o) => { const t = typesOfCategory(labelOf(o)); return t?.length === 1 && t[0] === cls; };
  const sels = await until(() => { const l = document.querySelectorAll('.filter-property .multiselect.filter-select'); return l.length ? [...l] : null; });
  for (const sel of sels || []) {
    const input = sel.querySelector('input');
    if (!input) continue;
    input.focus();
    await sleep(30);
    const isCat = options(sel).some((o) => typesOfCategory(labelOf(o))?.length);
    input.blur();
    if (isCat) return choose(sel, '', (list) => list.find(exact));
  }
  return false;
}
