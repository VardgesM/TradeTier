/*
 * Reads an item copied in the game (Ctrl+C, or Ctrl+Alt+C with tiers) in English or Russian. Pure, no DOM.
 * → { name, rarity, unique, base, cls, index, mods: [{ letter, filter, text, tier, value, floor, inverted }] } or null.
 * `floor` is the worst roll of the mod's tier; `filter` is null when we don't know the trade filter.
 */
import { norm } from '../content/detect.mjs';
import { computeAllTiers, tierCeil, tierFloor } from '../tiers/compute.mjs';
import * as Pool from './pool.mjs';

const RARITY = { rare: 'rare', редкий: 'rare', unique: 'unique', уникальный: 'unique', magic: 'magic', волшебный: 'magic', normal: 'normal', обычный: 'normal' };
// the kind of a mod, by the words before its name in { Prefix Modifier "…" (Tier: 1) }
const KIND = [[/fractured|расколот/i, 'f'], [/desecrated|очерн/i, 'd'], [/crafted|ремеслен|мастер/i, 'm'], [/implicit|собственн/i, 'i'],
  [/corrupt|оскверн|enchant|зачаров/i, 'h'], [/rune|augment|усилит|рун/i, 'r']];
const FLAG = { fractured: 'f', desecrated: 'd', crafted: 'm', implicit: 'i', enchant: 'h', rune: 'r', augment: 'r' };
const FLAG_RE = / \((fractured|desecrated|crafted|implicit|enchant|rune|augment)\)$/;
export const SKILL = /^(grants skill: level|дарует умение:.*уровня)/i; // a mod of its own kind, never marked
const N = String.raw`\d+(?:\.\d+)?`;
const NUMBER = new RegExp(String.raw`([+-]?${N})(?:\((-?${N})[-–](-?${N})\))?`, 'g');
const LOCAL = ['', ' (На предмете)', ' (Local)'];
const ARMED = /armour|helmet|gloves|boots|shield|buckler|focus|sword|axe|mace|spear|dagger|staff|flail|wand|bow|sceptre|trap|talisman|claw/;
// "20% reduced" on the item is "-20% increased" in the filter
const FLIP = [['increased', 'reduced'], ['more', 'less'], ['увеличение', 'уменьшение'], ['повышение', 'снижение'], ['повышение', 'понижение'], ['больше', 'меньше'], ['faster', 'slower'], ['быстрее', 'медленнее']];

function flips(text) {
  const out = [[text, 1]];
  for (const [good, bad] of FLIP) if (text.includes(bad)) out.push([text.replace(bad, good), -1]);
  for (const [good, bad] of FLIP) if (text.includes(good)) out.push([text.replace(good, bad), -1]); // a few filters are worded "reduced"
  return out;
}

// One mod text → the trade filter with the numbers it holds.
export const match = (letter, text, base) => matchText(letter, text, base)
  // "fire an additional Arrow" is "fire # additional Arrows" on the site
  || (/\ban additional \w+/i.test(text) ? matchText(letter, text.replace(/\ban additional (\w+)/i, '1 additional $1s'), base) : null);
function matchText(letter, text, base) {
  const nums = [...text.matchAll(NUMBER)];
  const local = !!base && ARMED.test(base.cls);
  // some filters keep a number in their wording, so also try leaving some as they are
  const masks = nums.length > 4 ? [0] : [...Array(2 ** nums.length).keys()].sort((a, b) => bits(a) - bits(b));
  for (const mask of masks) {
    let i = -1;
    const plain = text.replace(NUMBER, (m, v) => ((mask >> ++i) & 1 ? v.replace('+', '') : '#'));
    for (const [wording, sign] of flips(plain)) {
      const found = LOCAL.flatMap((s) => [...Pool.idsOnItem(letter, wording + s)].map((id) => ({ id, local: !!s })));
      if (!found.length) continue;
      const rolled = base ? found.filter((f) => Pool.rolls(base.index, f.id)).sort((a, b) => Pool.rolls(base.index, b.id) - Pool.rolls(base.index, a.id)) : [], sum = (list) => list.reduce((a, b) => a + b, 0);
      const value = sum(nums.filter((_, k) => !((mask >> k) & 1)).map((m) => Number(m[1]) * sign));
      // same wording, both possible here: the one whose tiers hold this number
      const fits = (f) => Pool.ladderFor([base.index], new Set([f.id]), letter === 'd')?.tiers.some((t) => value >= sum(t.ranges.map((r) => r[0])) && value <= sum(t.ranges.map((r) => r[1])));
      // special sources give crafted mods, so otherwise the usual ones come first
      const likely = letter === 'm' ? rolled : rolled.filter((f) => Pool.rolls(base.index, f.id) === Pool.rolls(base.index, rolled[0].id));
      const pick = (likely.length > 1 && likely.find(fits)) || rolled[0] || found.find((f) => f.local === local) || found[0];
      const used = nums.filter((_, k) => !((mask >> k) & 1)).map((m) => {
        const v = Number(m[1]) * sign, r = m[2] == null ? [v, v] : [Number(m[2]) * sign, Number(m[3]) * sign].sort((a, b) => a - b);
        return [v, ...r];
      });
      return { filter: Pool.filterFor(letter, pick.id), nums: used };
    }
  }
  return null;
}
const bits = (n) => n.toString(2).replace(/0/g, '').length;
const avg = (list) => (list.length ? Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 100) / 100 : null);

// Lines of one mod: a filter may cover several lines, or the mod may be a hybrid of several filters.
function readMod({ letter, tier, lines }, base) {
  const out = [];
  for (let i = 0; i < lines.length;) {
    let n = lines.length - i, hit = null;
    for (; n > 0 && !hit; n--) hit = match(letter, lines.slice(i, i + n).join('\n'), base);
    const text = lines.slice(i, i + (hit ? n + 1 : 1)).join(' ');
    i += hit ? n + 1 : 1;
    if (!hit) { out.push({ letter, filter: null, text, tier, value: null, floor: null, inverted: false }); continue; }
    const ladder = base && Pool.ladderFor([base.index], new Set([hit.filter.id]), letter === 'd'), value = avg(hit.nums.map((x) => x[0]));
    const inverted = ladder ? ladder.inverted : value < 0;
    let floor = avg(hit.nums.map((x) => x[inverted ? 2 : 1])), rank = tier;
    // outside of everything the base can roll: worth a check when the number was read off a picture
    const all = ladder?.tiers.flatMap((x) => [tierFloor(ladder, x), tierCeil(ladder, x)]);
    const odd = value == null ? hit.filter.en.includes('#') : !!all?.length && 'efd'.includes(letter) && (value < Math.min(...all) || value > Math.max(...all));
    // plain Ctrl+C has no tiers or ranges: find the tier the roll belongs to
    if (tier == null && letter !== 'r' && ladder) {
      const own = computeAllTiers(ladder).find((o) => (inverted ? value <= o.max : value >= o.min));
      if (own) { rank = own.tier; if (hit.nums.every((x) => x[1] === x[2])) floor = inverted ? own.max : own.min; }
    }
    out.push({ letter, filter: hit.filter, text, tier: rank, inverted, value, floor, odd });
  }
  return out;
}

export function parseItem(text) {
  const sections = String(text).replace(/\r/g, '').split(/\n?-{6,}\n?/).map((s) => s.split('\n').map((l) => l.trim()).filter(Boolean));
  const head = sections[0], at = head.findIndex((l) => /^(Rarity|Редкость):/i.test(l));
  if (sections.length < 2 || at < 0) return null;
  const rarity = RARITY[norm(head[at].split(':')[1])] || 'normal', names = head.slice(at + 1);
  const entry = Pool.baseInText(names.at(-1) || '');
  const base = entry && { names: [entry[0], entry[1]], index: entry[2], cls: Pool.profile(entry[2]).cls };

  const advanced = sections.some((s) => s.some((l) => /^\{.*\}$/.test(l)));
  const mods = [];
  for (const s of sections.slice(1)) {
    let cur = null, plain = false;
    for (const raw of s) {
      const header = /^\{\s*(.*?)\s*\}$/.exec(raw);
      if (header) {
        const kind = header[1].split(/["(—]/)[0], tier = /\((?:Tier|Rank|Уровень|Ранг|Тир)\D*(\d+)\)/i.exec(header[1]);
        plain = false;
        mods.push(cur = { letter: KIND.find(([re]) => re.test(kind))?.[1] || 'e', tier: tier ? Number(tier[1]) : null, lines: [] });
        continue;
      }
      if (/^\(.*\)$/.test(raw)) continue; // reminder text
      const flag = FLAG_RE.exec(raw), line = raw.replace(FLAG_RE, '').replace(/ — (Unscalable Value|Неизменяемое значение)$/i, '');
      if (cur && !flag) { cur.lines.push(line); continue; }
      if (!flag && SKILL.test(line)) { mods.push({ letter: 'k', tier: null, lines: [line], guess: true }); plain = false; continue; }
      if (!flag && advanced) continue;
      // without headers neighbouring lines may be one mod; an unmarked one could be any line of the item
      const letter = flag ? FLAG[flag[1]] : 'e', last = plain && mods.at(-1);
      if (last && last.letter === letter) last.lines.push(line);
      else mods.push({ letter, tier: null, lines: [line], guess: !flag });
      plain = true;
    }
  }

  const read = mods.flatMap((m) => readMod(m, base).filter((r) => r.filter || !m.guess));
  for (const r of read) r.tiers = r.tier ? [r.tier] : [];
  return { name: names.join(' '), title: names[0] || '', rarity, unique: rarity === 'unique', base, mods: joinMods(read) };
}

// What to search for at first: a unique item is found by its name; runes and implicits are rarely what one looks for.
export const isWanted = (item, mod) => !item.unique && 'efdm'.includes(mod.letter);
// With every affix required, a search result would mostly find just itself.
export const enough = (count) => Math.max(1, Math.ceil(count / 2));

// The search adds up mods with the same filter, so they become one row.
export function joinMods(mods) {
  const byFilter = new Map(), rows = [];
  for (const r of mods) {
    const key = r.filter && r.letter + r.filter.id, old = key && byFilter.get(key);
    if (!old) { rows.push(r); if (key) byFilter.set(key, r); continue; }
    old.tiers.push(...r.tiers);
    for (const k of ['value', 'floor']) if (old[k] != null && r[k] != null) old[k] = Math.round((old[k] + r[k]) * 100) / 100;
  }
  return rows;
}
