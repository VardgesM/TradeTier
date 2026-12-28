/*
 * Item type from the page's own filters, used to pick the right tier ladder
 * (e.g. one-handed vs two-handed weapons).
 *
 * The page shows only localized text, so assets/tiers.json carries lookups from the
 * category labels and base-item names of both languages to our type ids.
 */
let CATS = {};
let BASES = {};
export function setItemData(data) { CATS = data.cats; BASES = data.bases; }

export const norm = (s) => (s || '').replace(/[\s\u00a0↵]+/g, ' ').trim().toLowerCase();

// For comparing filter texts: the site drops some line breaks without leaving a space.
export const tight = (s) => norm(s).replace(/ /g, '');

// "Андвариус Золотое кольцо" (unique name + base): drop leading words until a base matches.
export function stripName(text, isBase) {
  const words = norm(text).replace(/ \([^)]*\)$/, '').split(' '); // "… (Legacy)" / "… (Наследие)"
  for (let i = 0; i < words.length; i++) {
    const base = words.slice(i).join(' ');
    if (isBase(base)) return base;
  }
  return null;
}
export const typeOfBase = (text) => BASES[stripName(text, (b) => Object.hasOwn(BASES, b))] || null;

export const typesOfCategory = (label) => CATS[norm(label)] || null;

// The item picked in the search bar, or ''.
export function pickedItem(doc = document) {
  const sb = doc.querySelector('.multiselect.search-select.modified');
  for (const s of [sb?.querySelector('input')?.value, sb?.querySelector('.multiselect__single')?.textContent]) {
    if (typeOfBase(s)) return s.replace(/\s+/g, ' ').trim();
  }
  return '';
}

// → Set of possible types (empty: an item we have no tiers for), or null when the page doesn't say.
export function detectTypes(doc = document) {
  const type = typeOfBase(pickedItem(doc));
  if (type) return new Set([type]);
  for (const sel of doc.querySelectorAll('.multiselect.filter-select.modified')) {
    const types = typesOfCategory(sel.querySelector('input')?.getAttribute('placeholder'));
    if (types) return new Set(types);
  }
  return null;
}

// Pick the ladder; `ambiguous` makes the control show its item-type dropdown.
export function resolveFamily(families, types = detectTypes()) {
  if (!families.length) return { family: null, ambiguous: false };
  // The item is known and can't have this mod: no tiers rather than another item's.
  const matched = types ? families.filter((f) => f.types.some((t) => types.has(t))) : families;
  return { family: matched[0] || null, ambiguous: matched.length > 1 };
}
