/* Operates the site's own dropdowns, so the search stays an ordinary site search. */
import { norm, tight, typesOfCategory } from '../content/detect.mjs';
import { idsOfText } from './pool.mjs';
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

async function choose(sel, query, pick, ms) {
  const input = sel.querySelector('input');
  input.focus();
  if (query) type(input, query);
  const opt = await until(() => pick(options(sel)), ms);
  if (opt) opt.click();
  else if (query) type(input, '');
  input.blur();
  return !!opt;
}

export function openFilters() {
  if (document.querySelector('.toggle-search-btn .collapsed')) document.querySelector('.toggle-search-btn').click();
}

// how the site marks each kind of filter (class mutate-type-…) → our letter
const LETTERS = { explicit: 'e', desecrated: 'd', fractured: 'f', crafted: 'm', implicit: 'i', enchant: 'h', rune: 'r', augment: 'r' };
const statRows = () => [...document.querySelectorAll('.filter.full-span')]
  .filter((r) => r.querySelector('input.minmax') && r.querySelector('.filter-title .mutate-type'));

// The stat filters of the current search, whatever they are.
export function selected() {
  return statRows().map((row) => {
    const { type: kind, text } = readTitle(row.querySelector('.filter-title')), letter = LETTERS[kind] || '';
    const [min, max] = [...row.querySelectorAll('input.minmax')].map((i) => i.value);
    const control = row.querySelector('.poe2tf-control.is-set:not([hidden]) .poe2tf-label');
    return {
      row, letter, text, ids: idsOfText(letter, text), label: row.querySelector('.mutate-type').textContent.trim(),
      min: min || '', max: max || '', tier: control?.textContent || '', off: !!row.querySelector('.toggle-btn.off'),
    };
  });
}
export const isFor = (f, a) => f.letter === a.letter && f.ids.has(a.id);

function fill(row, value, inverted) {
  const [min, max] = row.querySelectorAll('input.minmax');
  const [box, other] = inverted ? [max, min] : [min, max];
  if (other?.value) setNativeValue(other, '');
  if (box) setNativeValue(box, value ?? '');
}

// Adds the affix (or reuses its row) and fills the number. → false if the site doesn't offer it.
export async function addStat(a, langs, value, inverted) {
  openFilters();
  const old = selected().find((f) => isFor(f, a));
  if (old) { fill(old.row, value, inverted); return true; }
  const sel = await until(() => document.querySelector('.filter-select-mutate'));
  if (!sel) return false;
  const before = statRows().length;
  for (const lang of langs) {
    const want = tight(a[lang]);
    // an input can't hold line breaks: search for the longest line, then compare the whole text
    const query = a[lang].split('\n').reduce((x, y) => (y.length > x.length ? y : x));
    const ok = await choose(sel, query, (list) => {
      const same = list.filter((o) => {
        const cls = [...(o.querySelector('.mutate-type')?.classList || [])].find((c) => c.startsWith('mutate-type-'));
        return LETTERS[cls?.slice(12)] === a.letter && tight(labelOf(o)) === want;
      });
      return same[a.pos[lang]] || null; // `pos` tells apart filters with identical wording
    }, 1200);
    if (!ok) continue;
    const added = await until(() => statRows().length > before && selected().filter((f) => isFor(f, a)).pop());
    if (added && value != null) fill(added.row, value, inverted);
    return !!added;
  }
  return false;
}

// Removes every filter `match` accepts. Rows are looked up again each time: the site may
// reuse the elements of a removed row for the next one.
export async function removeStats(match) {
  for (;;) {
    const f = selected().find(match);
    if (!f) return true;
    const n = statRows().length, btn = f.row.querySelector('.remove-btn');
    if (!btn) return false;
    btn.click();
    if (!await until(() => statRows().length < n, 1500)) return false;
  }
}

export async function setBase(names) {
  const sel = document.querySelector('.multiselect.search-select');
  for (const name of sel ? names : []) if (await choose(sel, name, (list) => list.find((o) => labelOf(o) === norm(name)), 1200)) return true;
  return false;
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
