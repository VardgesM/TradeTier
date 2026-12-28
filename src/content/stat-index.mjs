/* Mod text (any language) → { families, ids, templates }. */
import { norm } from './detect.mjs';

export const statNumber = (id) => /stat_(\d+)/.exec(id || '')?.[1] ?? null;

export function buildIndex(stats) {
  const idx = new Map();
  for (const s of stats) {
    const entry = { ...s, isAveraged: s.tiers[0].ranges.length === 2 };
    for (const text of new Set(s.texts.map(norm))) {
      let hit = idx.get(text);
      if (!hit) idx.set(text, (hit = { families: [], ids: new Set(), templates: new Set() }));
      hit.families.push(entry);
      s.ids.forEach((i) => hit.ids.add(i));
      s.texts.forEach((x) => hit.templates.add(x));
    }
  }
  return idx;
}
