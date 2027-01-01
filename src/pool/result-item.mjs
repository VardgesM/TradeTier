/*
 * A search result as an item, the same shape parseItem() gives. Pure, no DOM.
 * The site names the filter of every line itself, so only the numbers are read from the text.
 */
import { parseLabels, parseRanges, readRolls, sumLabelRanges } from '../content/detect-tier.mjs';
import * as Pool from './pool.mjs';
import { norm } from '../content/detect.mjs';
import { match, joinMods, isWanted, enough } from './item.mjs';

const LETTERS = { explicit: 'e', fractured: 'f', desecrated: 'd', crafted: 'm', implicit: 'i', enchant: 'h', rune: 'r', augment: 'r' };
const avg = (list) => Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 100) / 100;

// label: "P4 [80—99] + S2 [10—12]", or just "[7—13]" for a mod without tiers
function rangesOf(labels, label) {
  if (labels.length) return sumLabelRanges(labels);
  const inside = /\[([^\]]+)\]/.exec(label || '');
  return inside && parseRanges(inside[1]);
}

function readLine({ field, text, label }, base) {
  const [, type, id] = /^stat\.(\w+)\.stat_(\d+(?:\|\d+)?)/.exec(field || '') || [], letter = LETTERS[type];
  if (!letter) return null;
  const labels = parseLabels(label, true), tiers = labels.map((l) => l.tier);
  const known = Pool.filterFor(letter, id), read = match(letter, text, base);
  const filter = known || read?.filter || null;
  const mod = { letter, filter, stat: `${type}.stat_${id}`, text, tier: tiers[0] ?? null, tiers, value: null, floor: null, inverted: false, odd: false };
  if (!filter || !filter.en.includes('#')) return mod;

  const ranges = rangesOf(labels, label);
  let rolls = read?.nums.length ? read.nums.map((n) => n[0]) : readRolls(text, [], ranges?.length || 1);
  if (!rolls) return mod;
  // "35% reduced" is stored as -35, and the range says so
  if (ranges?.every((r) => Math.max(...r) <= 0)) rolls = rolls.map((v) => -Math.abs(v));
  else if (ranges?.every((r) => Math.min(...r) >= 0)) rolls = rolls.map(Math.abs);
  mod.value = avg(rolls);
  const ladder = base && 'efd'.includes(letter) && Pool.ladderFor([base.index], new Set([id]), letter === 'd');
  mod.inverted = ladder ? ladder.inverted : mod.value < 0;
  const fits = ranges?.length === rolls.length;
  mod.floor = fits ? avg(ranges.map((r) => (mod.inverted ? Math.max(...r) : Math.min(...r)))) : mod.value;
  return mod;
}

// names: the header lines; lines: [{ field: 'stat.explicit.stat_1', text, label }]
export function itemFromResult({ names, rarity, lines }) {
  const entry = Pool.baseInText(names.at(-1) || '');
  const base = entry && { names: [entry[0], entry[1]], index: entry[2], cls: Pool.profile(entry[2]).cls };
  const mods = joinMods(lines.map((l) => readLine(l, base)).filter(Boolean));
  return { name: names.join(' '), title: names[0] || '', rarity, unique: rarity === 'unique', base, mods };
}

// The site's own query for similar items. Everything but the item and its affixes stays as in `query`.
export function similarQuery(item, query) {
  const { name, term, ...rest } = query || { status: { option: 'any' } };
  const mods = item.mods.filter((m) => isWanted(item, m)), min = enough(mods.length);
  const filters = mods.map((m) => ({ id: m.stat, ...(m.floor == null ? {} : { value: { [m.inverted ? 'max' : 'min']: m.floor } }) }));
  const out = { ...rest, stats: [{ type: 'and', filters: min < mods.length ? [] : filters }] };
  if (min < mods.length) out.stats.push({ type: 'count', value: { min }, filters });
  // the base in the language of the page: the site doesn't know it by the other name
  if (item.base) out.type = item.base.names.find((n) => norm(item.name).includes(norm(n))) || item.base.names[0];
  if (item.unique && item.title) out.name = item.title;
  return out;
}
