/*
 * How many prefixes and suffixes an item can still get. Pure, no DOM.
 *
 * The site labels every mod with its side, tier and name ("P4 [80—99]", "Robust (≥38)");
 * mods summed into one line are joined with " + ". A hybrid mod takes two lines with the same
 * label and name. Anything unclear gives null: no number is better than a wrong one.
 */
import { parseLabels } from './detect-tier.mjs';

const LIMIT = { rare: 3, magic: 1 };
const NO_LIMIT_KNOWN = new Set(['tablet']);
const ONLY_MAGIC = new Set(['life-flask', 'mana-flask', 'charm']);
// "+1 Prefix Modifier allowed", mostly an implicit of the base
export const ALLOWED = { 3182714256: 'P', 718638445: 'S' };

function limits(rarity, cls, allowed) {
  if (!LIMIT[rarity] || !cls || NO_LIMIT_KNOWN.has(cls) || (rarity === 'rare' && ONLY_MAGIC.has(cls))) return null;
  if (rarity === 'magic' && ('P' in allowed || 'S' in allowed)) return null;
  const n = rarity === 'rare' && cls === 'jewel' ? 2 : LIMIT[rarity];
  return { P: n + (allowed.P ?? 0), S: n + (allowed.S ?? 0) };
}

/*
 * lines: [{ id, label: 'P4 [80—99] + S2 [10—12]', name: 'Robust (≥38) + of Skill (≥20)' }]
 * isOwn(id, side, ranges, level): such a mod exists by itself, i.e. the line isn't half of a hybrid.
 * It is needed for Russian texts, where prefixes have no names and two of them can look alike.
 */
export function freeSlots({ rarity, cls, lines, allowed = {}, isOwn = () => false }) {
  const max = limits(rarity, cls, allowed);
  if (!max || !lines.length) return null; // no mods at all: an unidentified item
  const named = new Set(), nameless = new Map(), used = { P: 0, S: 0 };
  for (const { id, label, name } of lines) {
    const labels = (label || '').split(' + ').map((s) => /^\s*([PS])\d+(?!\d)/.exec(s) && parseLabels(s, true)[0]);
    const names = (name || '').split(' + ').map((n) => n.trim());
    if (labels.some((l) => !l) || names.length !== labels.length) return null;
    labels.forEach((l, i) => {
      const key = `${l.affix}${l.tier}|${names[i]}`;
      if (names[i] && names[i][0] !== '(') { named.add(key); return; }
      const level = Number(/≥(\d+)/.exec(names[i])?.[1] || 1);
      if (cls === 'jewel' || isOwn(id, l.affix, l.ranges, level)) used[l.affix]++;
      else nameless.set(key, (nameless.get(key) || 0) + 1);
    });
  }
  for (const k of named) used[k[0]]++;
  for (const [k, n] of nameless) {
    if (n > 2) return null; // several hybrids that can't be told apart
    used[k[0]]++;
  }
  const free = { P: max.P - used.P, S: max.S - used.S };
  return free.P >= 0 && free.S >= 0 ? free : null;
}
