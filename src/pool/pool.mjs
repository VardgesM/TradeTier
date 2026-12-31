/* Which affixes, with which tiers, a base can roll (assets/pool.json). Pure, no DOM. */
import { norm, tight, stripName } from '../content/detect.mjs';
import { buildCombinedFamily } from '../content/affix.mjs';

let P = null;
let rest = { filters: {}, aliases: {} }; // filters no base rolls today (assets/filters.json), needed only to read items
let byName = new Map();
const cache = new Map();

export function setPool(data, others) {
  P = data;
  if (others) {
    rest = { filters: { ...others.filters }, aliases: others.aliases };
    for (const [id, letters, en, ru, a = 0, b = 0] of others.options || []) for (const c of letters) rest.filters[c + id] = [en, ru, a, b];
  }
  byName = new Map();
  cache.clear();
  P.bases.forEach((b) => { for (const n of [norm(b[0]), norm(b[1])]) if (!byName.has(n)) byName.set(n, b); });
}

export const profile = (i) => P.profiles[i];
export const profilesOf = (cls) => P.profiles.map((p, i) => ({ ...p, i })).filter((p) => p.cls === cls);
export const classes = () => [...new Set(P.profiles.map((p) => p.cls))];
export const baseList = () => P.bases;

// "Золотое кольцо" or "Андвариус Золотое кольцо" → { index, unique }, or null
export function profileOfBase(text) {
  const base = stripName(text, (n) => byName.has(n));
  return base == null ? null : { index: byName.get(base)[2], entry: byName.get(base), unique: base !== norm(text) };
}

const memo = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };

export const filterOf = (l) => P.filters[(l.kind === 'd' ? 'd' : 'e') + l.id];
export const familyOfLadder = (i) => memo(`l${i}`, () => {
  const l = P.ladders[i], cls = new Set(P.profiles.filter((p) => p.mods.includes(i)).map((p) => p.cls));
  return {
    ids: [l.id], affix: l.affix, types: [...cls], inverted: !!l.inv, mixed: !!l.mixed, isAveraged: l.tiers[0]?.[1].length === 2,
    tiers: l.tiers.map(([ilvl, ranges], n) => ({ tier: n + 1, ilvl, ranges })),
  };
});

/*
 * The ladder of a stat on one base, or null when the base can't roll it.
 * Same stat as prefix and suffix: the search adds them up, so the ladders are combined.
 */
export function familyOn(index, ids, desecrated) {
  const key = `${index}|${[...ids].sort()}|${desecrated}`;
  return memo(key, () => {
    const mine = P.profiles[index].mods.filter((i) => ids.has(P.ladders[i].id) && P.ladders[i].tiers.length);
    const own = mine.filter((i) => (P.ladders[i].kind === 'd') === desecrated);
    const fams = (own.length ? own : mine).map(familyOfLadder);
    if (!fams.length) return null;
    const [a, b] = fams;
    const both = fams.length === 2 && a.ids[0] === b.ids[0] && a.affix !== b.affix && a.inverted === b.inverted;
    return both ? buildCombinedFamily(fams) : a;
  });
}

/*
 * What can be searched on the given profiles, as one kind of filter:
 *   e regular (plus desecrated-only mods)   f fractured   d desecrated   m crafted
 *   i implicit (`base` narrows it to one base)   h enchantments from corruption   r runes and other augments
 * (p, pseudo, is in pseudoList)
 * `tiers` is false when the ladder isn't known for that kind.
 */
export function affixesOf(indexes, letter = 'e', base = null) {
  const seen = new Map();
  const put = (i) => {
    const l = P.ladders[i], k = `${l.id}|${l.affix}|${l.kind}`, old = seen.get(k);
    if (old == null) seen.set(k, { i, clash: false });
    else if (old.i !== i && letter in EXTRA) old.clash = true; // differs between bases
    else if (P.ladders[old.i].hybrid && !l.hybrid) old.i = i;
  };
  if (letter === 'i') P.bases.filter((b) => (base ? b === base : indexes.includes(b[2]))).forEach((b) => b[3].forEach(put));
  else for (const p of indexes) (letter in EXTRA ? P.profiles[p].extra : P.profiles[p].mods).forEach(put);

  return [...seen.values()].flatMap(({ i, clash }) => {
    const l = P.ladders[i];
    if (letter in EXTRA ? l.kind !== letter : l.kind === 'd' && letter !== 'e' && letter !== 'd') return [];
    const as = letter === 'e' && l.kind === 'd' ? 'd' : letter, f = P.filters[as + l.id];
    if (!f) return []; // the site has no such filter
    return {
      index: i, id: l.id, letter: as, affix: l.affix, kind: l.kind, hybrid: !!l.hybrid, tiers: !clash && letter !== 'm' && l.tiers.length > 0,
      en: f[0], ru: f[1], pos: { en: f[2], ru: f[3] },
    };
  });
}
const EXTRA = { i: 1, h: 1, r: 1 };

// Pseudo filters: the site works them out from the whole item, so they don't depend on the base.
// `affix` is the section: sums of values, or how many mods of a kind the item has.
export const pseudoList = () => memo('pseudo', () => Object.entries(P.filters)
  .filter(([k]) => k[0] === 'p' && k !== 'pnumber_of_uses_remaining') // tablets only, and they have no affix list
  .map(([k, f]) => ({
    id: k.slice(1), letter: 'p', affix: /^(number_of|count)_/.test(k.slice(1)) ? 'counts' : 'sums', kind: 'p', tiers: false,
    en: f[0], ru: f[1], pos: { en: f[2], ru: f[3] },
  })));
export const runeNames = (i) => P.ladders[i].tiers.map((t) => t[2]);

// A filter's wording in either language → stat numbers. The site can show English texts on
// a localized page (its data is cached for a few minutes after switching languages).
const unsigned = (s) => tight(s).replace(/\+#/g, '#'); // some filters are worded "+#%"
const textIndex = ({ filters, aliases }) => {
  const m = new Map();
  for (const [k, f] of Object.entries(filters)) for (const x of [f[0], f[1], ...(aliases[k] || [])]) {
    const key = `${k[0]}|${unsigned(x)}`;
    if (!m.has(key)) m.set(key, new Set());
    m.get(key).add(k.slice(1));
  }
  return m;
};
const NONE = new Set();
export const idsOfText = (letter, text) => memo('texts', () => textIndex(P)).get(`${letter}|${unsigned(text)}`) || NONE;
// the same over all filters of the site
export function idsOnItem(letter, text) {
  const own = idsOfText(letter, text);
  return own.size ? own : memo('texts-rest', () => textIndex(rest)).get(`${letter}|${unsigned(text)}`) || NONE;
}

// Every filter wording of an item's own mods, in both languages.
export const wordings = () => memo('wordings', () => [...new Set([P, rest].flatMap(({ filters, aliases }) =>
  Object.entries(filters).filter(([k]) => k[0] !== 'p').flatMap(([k, f]) => [f[0], f[1], ...(aliases[k] || [])])))]);

// A filter as the views use it, or null when we don't have it.
export function filterFor(letter, id) {
  const f = P.filters[letter + id] || rest.filters[letter + id];
  return f ? { id, letter, en: f[0], ru: f[1], pos: { en: f[2], ru: f[3] } } : null;
}
// Several filters can share a wording: prefer the one these bases roll.
export function bestId(ids, indexes = []) {
  const rolled = new Set(indexes.flatMap((p) => P.profiles[p].mods).map((i) => P.ladders[i].id));
  return [...ids].find((id) => rolled.has(id)) ?? [...ids][0] ?? null;
}
// 2: rolls by itself, 1: only from a special source (an essence, a rune…), 0: never
export const rolls = (index, id) => Math.max(0, ...P.profiles[index].mods.filter((i) => P.ladders[i].id === id).map((i) => (P.ladders[i].kind === 's' ? 1 : 2)));
// Whether a base rolls this very tier as a mod of its own, not as a part of a hybrid one.
export const isOwnMod = (index, id, affix, ranges, level) => P.profiles[index].mods.map((i) => P.ladders[i])
  .some((l) => l.id === id && l.affix === affix && !l.hybrid
    && l.tiers.some(([ilvl, r]) => Math.max(1, ilvl) === level && JSON.stringify(r) === JSON.stringify(ranges)));
// The ladder of a filter on the given bases; without bases, only if there is just one.
export function ladderFor(indexes, ids, desecrated) {
  for (const p of indexes || []) { const f = familyOn(p, ids, desecrated); if (f) return f; }
  if (indexes?.length) return null;
  const all = P.ladders.flatMap((l, i) => ('nds'.includes(l.kind) && !l.hybrid && l.tiers.length && ids.has(l.id) ? [i] : []));
  return all.length === 1 ? familyOfLadder(all[0]) : null;
}
// The longest base name inside a line: magic items wrap it in affix names.
export function baseInText(text) {
  const t = ` ${norm(text)} `;
  let best = null;
  for (const [name, b] of byName) if (t.includes(` ${name} `) && (!best || name.length > best[0].length)) best = [name, b];
  return best ? best[1] : null;
}

// Every word must occur, in any order.
export function matches(text, query) {
  const t = norm(text).replace(/ё/g, 'е');
  return norm(query).replace(/ё/g, 'е').split(' ').every((w) => t.includes(w));
}
