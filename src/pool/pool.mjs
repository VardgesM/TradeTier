/* Which affixes, with which tiers, a base can roll (assets/pool.json). Pure, no DOM. */
import { norm, stripName } from '../content/detect.mjs';
import { buildCombinedFamily } from '../content/affix.mjs';

let P = null;
let byName = new Map();
const cache = new Map();

export function setPool(data) {
  P = data;
  byName = new Map();
  cache.clear();
  P.bases.forEach(([en, ru, i]) => { for (const n of [norm(en), norm(ru)]) if (!byName.has(n)) byName.set(n, i); });
}

export const profile = (i) => P.profiles[i];
export const profilesOf = (cls) => P.profiles.map((p, i) => ({ ...p, i })).filter((p) => p.cls === cls);
export const classes = () => [...new Set(P.profiles.map((p) => p.cls))];
export const baseList = () => P.bases;

// "Золотое кольцо" or "Андвариус Золотое кольцо" → { index, unique }, or null
export function profileOfBase(text) {
  const base = stripName(text, (n) => byName.has(n));
  return base == null ? null : { index: byName.get(base), unique: base !== norm(text) };
}

const memo = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };

export const filterOf = (l) => P.filters[(l.kind === 'd' ? 'd' : 'e') + l.id];
export const familyOfLadder = (i) => memo(`l${i}`, () => {
  const l = P.ladders[i], cls = new Set(P.profiles.filter((p) => p.mods.includes(i)).map((p) => p.cls));
  return {
    ids: [l.id], affix: l.affix, types: [...cls], inverted: !!l.inv, mixed: !!l.mixed, isAveraged: l.tiers[0][1].length === 2,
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
    const mine = P.profiles[index].mods.filter((i) => ids.has(P.ladders[i].id));
    const own = mine.filter((i) => (P.ladders[i].kind === 'd') === desecrated);
    const fams = (own.length ? own : mine).map(familyOfLadder);
    if (!fams.length) return null;
    const [a, b] = fams;
    const both = fams.length === 2 && a.ids[0] === b.ids[0] && a.affix !== b.affix && a.inverted === b.inverted;
    return both ? buildCombinedFamily(fams) : a;
  });
}

// Affixes of one profile, or of several (a whole class) without repeats.
export function affixesOf(indexes) {
  const seen = new Map();
  for (const p of indexes) for (const i of P.profiles[p].mods) {
    const l = P.ladders[i], k = `${l.id}|${l.affix}|${l.kind}`, old = seen.get(k);
    if (old == null || (P.ladders[old].hybrid && !l.hybrid)) seen.set(k, i);
  }
  return [...seen.values()].map((i) => {
    const l = P.ladders[i], f = filterOf(l);
    return { index: i, id: l.id, affix: l.affix, kind: l.kind, hybrid: !!l.hybrid, en: f[0], ru: f[1], pos: { en: f[2], ru: f[3] } };
  });
}

// Every word must occur, in any order.
export function matches(text, query) {
  const t = norm(text).replace(/ё/g, 'е');
  return norm(query).replace(/ё/g, 'е').split(' ').every((w) => t.includes(w));
}
