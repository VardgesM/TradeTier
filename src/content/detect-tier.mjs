/* Pure helpers that read a result's mod line (unit-tested in tests/). */
const NUM = '[+\\-−]?\\d+(?:[.,]\\d+)?';
export const toNum = (s) => parseFloat(String(s).replace('−', '-').replace(',', '.'));

export function templateToRegex(template) {
  const esc = template.replace(/[\s↵]+/g, ' ').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // "+#%" and "#%" both occur; the sign belongs to the number
  return new RegExp(`^${esc.replace(/\\\+#/g, '#').replace(/#/g, `(${NUM})`).replace(/ /g, '\\s+')}$`, 'i');
}

/*
 * The rolled numbers, or null. Templates are tried first. Wording can differ from the
 * filter text ("28% уменьшение…" for a "…увеличение" stat, plural forms), so the
 * fallback takes the line's numbers when there are exactly as many as the mod has rolls.
 */
export function readRolls(text, regexes, count) {
  for (const re of regexes) {
    const m = re.exec(text);
    if (m) return m.slice(1).map(toNum);
  }
  const all = (text.match(new RegExp(NUM, 'g')) || []).map(toNum);
  return all.length === count ? all : null;
}

// "P4 [80—99] + S2 [10—12]" → [{affix, tier, ranges}]. `loose` = the text is the
// label alone; otherwise a bracket is required so mod text can't match.
export function parseLabels(text, loose = false) {
  const re = loose ? /([A-Z])(\d+)(?:\s*\[([^\]]+)\])?/g : /([A-Z])(\d+)\s*\[([^\]]+)\]/g;
  return [...(text || '').matchAll(re)].map((m) => ({
    affix: m[1], tier: Number(m[2]), ranges: m[3] ? parseRanges(m[3]) : null,
  }));
}

// "20—24 to 33—36" → [[20,24],[33,36]]; a fixed value "5" → [[5,5]]. The word between
// the two halves is localized, so only the numbers and the dash are read.
export function parseRanges(text) {
  const n = '-?\\d+(?:[.,]\\d+)?';
  const out = [...text.matchAll(new RegExp(`(${n})(?:[—–](${n}))?`, 'g'))]
    .map((m) => [toNum(m[1]), toNum(m[2] ?? m[1])]);
  return out.length ? out : null;
}

export function sumLabelRanges(labels) {
  if (!labels.length || labels.some((l) => !l.ranges || l.ranges.length !== labels[0].ranges.length)) return null;
  return labels[0].ranges.map((_, i) => labels.reduce((a, l) => [a[0] + l.ranges[i][0], a[1] + l.ranges[i][1]], [0, 0]));
}

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
export const rollValue = (rolls) => mean(rolls);

// Position of a roll in its band, 0–100 with 100 = best. null for a fixed band.
export function rollPercentile(rolls, ranges, inverted = false) {
  const lo = mean(ranges.map((r) => Math.min(...r)));
  const hi = mean(ranges.map((r) => Math.max(...r)));
  if (!(hi > lo)) return null;
  const p = Math.max(0, Math.min(1, (rollValue(rolls) - lo) / (hi - lo)));
  return Math.round((inverted ? 1 - p : p) * 100);
}

export const quality = (pct) => (pct == null ? null : pct >= 66 ? 'high' : pct <= 34 ? 'low' : 'mid');
