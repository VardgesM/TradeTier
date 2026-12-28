/* assets/pool.json: affixes per base, computed from the game's own spawn rules. */
import { hashesOf } from './trade-hash.mjs';

const NUM = String.raw`[+-]?\(-?[\d.]+-+[\d.]+\)|[+-]?\d+(?:\.\d+)?`;
const clean = (t) => t.replace(/\[([^\]|]*\|)?([^\]]*)\]/g, '$2').replace(/\s+/g, ' ').trim();
const keyOf = (t) => t.replace(new RegExp(NUM, 'g'), '#').replace(/\+?#/g, '#').toLowerCase();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function range(token, negate) {
  const m = /^([+-]?)\((-?[\d.]+)-(-?[\d.]+)\)$/.exec(token);
  let [a, b] = m ? [Number(m[2]), Number(m[3])] : [Number(token), Number(token)];
  if ((m?.[1] === '-') !== negate) [a, b] = [-a, -b];
  return [Math.min(a, b) + 0, Math.max(a, b) + 0];
}

// A tag decides at its first match, like in the game.
const spawns = (mod, tags) => (mod.spawn.find(([t]) => tags.has(t))?.[1] ?? 0) > 0;

const VARIANTS = {
  str_armour: ['Armour', 'Броня'], dex_armour: ['Evasion', 'Уклонение'], int_armour: ['Energy Shield', 'Энергощит'],
  str_dex_armour: ['Armour / Evasion', 'Броня / Уклонение'], str_int_armour: ['Armour / Energy Shield', 'Броня / Энергощит'],
  dex_int_armour: ['Evasion / Energy Shield', 'Уклонение / Энергощит'], str_dex_int_armour: ['All defences', 'Все виды защиты'],
};

export function buildPool({ read, LANGS, CLASS, norm, statNumber, stats, bases }) {
  // trade filters by wording, and per filter: its text and position among same-worded ones
  const byKey = new Map();
  const filters = {}; // "e123" / "d123" → [enText, ruText, enPosition, ruPosition]
  LANGS.forEach((lang, li) => {
    for (const g of read(`${lang}-stats`).result) {
      if (g.id !== 'explicit' && g.id !== 'desecrated') continue;
      const seen = new Map();
      for (const e of g.entries) {
        const text = e.text.replace(/\s+/g, ' ').trim(), id = statNumber(e.id);
        const pos = seen.get(text) ?? 0;
        seen.set(text, pos + 1);
        const f = (filters[g.id[0] + id] ??= ['', '', 0, 0]);
        if (f[li]) continue; // stats with several options share a number
        f[li] = e.text.replace(/\n/g, ' ').trim(); f[li + 2] = pos; // double spaces kept: the site's search needs them
        if (lang === 'en' && g.id === 'explicit') {
          const plain = text.replace(/ \(Local\)$/, ''), k = keyOf(plain);
          if (!byKey.has(k)) byKey.set(k, []);
          byKey.get(k).push({ id, re: new RegExp(`^${esc(plain).replace(/\\\+#|#/g, `(${NUM})`)}$`, 'i') });
        }
      }
    }
  });

  let unmatched = 0;
  const parsed = [];
  for (const mod of read('mods')) {
    const lines = mod.text.split('\n').map(clean), hashes = hashesOf(mod.stats);
    const parts = [];
    for (const line of lines) {
      let hits = [], neg = false;
      for (const [l, n] of [[line, false], [line.replace(/\breduced\b/i, 'increased'), true], [line.replace(/\bless\b/i, 'more'), true]]) {
        if (n && l === line) continue;
        hits = (byKey.get(keyOf(l)) || []).map((c) => ({ id: c.id, m: c.re.exec(l) })).filter((c) => c.m && c.m.length > 1);
        neg = n;
        if (hits.length) break;
      }
      const hit = hits.find((c) => hashes.has(c.id)) || (hits.length === 1 ? hits[0] : null);
      if (hit) parts.push({ id: hit.id, ranges: hit.m.slice(1).map((x) => range(x, neg)) });
      else if (/\d/.test(line)) { unmatched++; if (process.env.VERBOSE) console.log('  ?', mod.type, '|', line); }
    }
    if (parts.length) parsed.push({ ...mod, parts, hybrid: lines.length > 1 });
  }

  const ladders = [], ladderIdx = new Map();
  const intern = (l) => {
    const k = JSON.stringify(l);
    if (!ladderIdx.has(k)) { ladderIdx.set(k, ladders.length); ladders.push(l); }
    return ladderIdx.get(k);
  };
  const sum = (ranges) => ranges.flat().reduce((a, b) => a + b, 0);

  function modsFor(base) {
    const tags = new Set(base.tags), groups = new Map();
    for (const mod of parsed) {
      const des = mod.domain === 'desecrated';
      if (!(des ? base.domain !== 'flask' : mod.domain === base.domain) || !spawns(mod, tags)) continue;
      for (const p of mod.parts) {
        // only filters the site offers for that kind of mod
        const kind = des && filters[`d${p.id}`] ? 'd' : 'n';
        const k = [p.id, mod.affix, kind].join('|');
        if (!groups.has(k)) groups.set(k, new Map());
        const types = groups.get(k), tk = `${mod.hybrid ? 1 : 0}${mod.type}`;
        if (!types.has(tk)) types.set(tk, []);
        types.get(tk).push([mod.level, p.ranges]);
      }
    }
    const out = [];
    for (const [k, types] of groups) {
      const [id, affix, kind] = k.split('|');
      // a mod of its own beats the same stat inside a hybrid; then the longest ladder
      const [tk, tiers] = [...types].sort((a, b) => a[0][0] - b[0][0] || b[1].length - a[1].length)[0];
      const n = tiers[0][1].length;
      if (n > 2 || tiers.some((t) => t[1].length !== n)) continue;
      const inv = tiers.every((t) => t[1].every((r) => r[1] < 0));
      const uniq = [...new Map(tiers.map((t) => [JSON.stringify(t[1]), t])).values()];
      uniq.sort((a, b) => (sum(b[1]) - sum(a[1])) * (inv ? -1 : 1) || b[0] - a[0]);
      out.push(intern({ id, affix, kind, ...(tk[0] === '1' && { hybrid: 1 }), ...(inv && { inv: 1 }), tiers: uniq }));
    }
    return out.sort((a, b) => a - b);
  }

  // Bases with the same possible mods share a profile.
  const names = Object.fromEntries(LANGS.map((l) => [l, read(`${l}-bases`)]));
  const profiles = [], profIdx = new Map(), baseNames = [], seenNames = new Set();
  // ordinary bases first: radius and other special jewels must not name or lead a class
  const special = (b) => b.tags.includes('not_for_sale');
  for (const [key, base] of Object.entries(names.en).sort((a, b) => special(a[1]) - special(b[1]))) {
    const cls = CLASS[base.item_class], en = norm(base.name);
    if (!cls || bases[en] !== cls) continue; // not on the trade site
    const mods = modsFor(base), k = `${cls}|${mods}`;
    if (!profIdx.has(k)) {
      const v = base.tags.map((t) => VARIANTS[t]).find(Boolean);
      profIdx.set(k, profiles.length);
      profiles.push({ cls, name: v || [base.name, names.ru[key].name], ...(v && { variant: 1 }), mods, bases: 0 });
    }
    const i = profIdx.get(k);
    profiles[i].bases++;
    if (!seenNames.has(en)) { seenNames.add(en); baseNames.push([base.name, names.ru[key]?.name || base.name, i]); }
  }
  // Mods from special sources that the spawn rules don't give and only PoE2DB lists for a
  // class. Skipped when the class has that ladder anyway: PoE2DB data mixes up local and
  // global filters, and a mod another variant of the class rolls is impossible on this one.
  const shape = (affix, tiers) => affix + JSON.stringify(tiers);
  for (const cls of new Set(profiles.map((p) => p.cls))) {
    const own = profiles.filter((p) => p.cls === cls), known = own.flatMap((p) => p.mods.map((i) => ladders[i]));
    const ids = new Set(known.map((l) => l.id)), shapes = new Set(known.map((l) => shape(l.affix, l.tiers.map((t) => t[1]))));
    for (const s of stats) {
      if (!s.types.includes(cls) || s.ids.some((i) => ids.has(i))) continue;
      if (s.tiers.length > 1 && shapes.has(shape(s.affix, s.tiers.map((t) => t.ranges)))) continue;
      const i = intern({ id: s.ids[0], affix: s.affix, kind: 's', ...(s.inverted && { inv: 1 }), ...(s.mixed && { mixed: 1 }), tiers: s.tiers.map((t) => [t.ilvl, t.ranges]) });
      own.forEach((p) => p.mods.push(i));
    }
  }

  const used = new Set(ladders.map((l) => (l.kind === 'd' ? 'd' : 'e') + l.id));
  console.log(`pool: ${parsed.length} game mods, ${unmatched} lines without a trade filter`);
  return { filters: Object.fromEntries(Object.entries(filters).filter(([k]) => used.has(k))), ladders, profiles, bases: baseNames };
}
