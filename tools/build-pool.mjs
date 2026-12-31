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

// trade stat groups we use → the letter that prefixes a filter key
const GROUPS = { explicit: 'e', desecrated: 'd', fractured: 'f', crafted: 'm', implicit: 'i', enchant: 'h', rune: 'r', pseudo: 'p' };

// Which bases a rune, soul core or idol can go into, by the game's own slot names.
const MELEE = ['claw', 'dagger', 'one-hand-sword', 'one-hand-axe', 'one-hand-mace', 'spear', 'flail', 'two-hand-sword', 'two-hand-axe', 'two-hand-mace', 'quarterstaff', 'talisman'];
const MARTIAL = [...MELEE, 'bow', 'crossbow', 'trap'];
const only = (...list) => (b, cls) => list.includes(cls);
const isArmour = (b) => b.tags.includes('armour'), isShield = (b) => b.tags.includes('shield');
const isWeapon = only(...MARTIAL, 'wand', 'staff', 'sceptre');
const SLOTS = {
  All: (b, c) => isArmour(b) || isWeapon(b, c), Armour: isArmour, Shield: isShield,
  'Buckler or Targe': (b) => b.tags.includes('buckler') || b.tags.includes('targe'),
  'Non-parrying Shields': (b) => isShield(b) && !b.tags.includes('buckler') && !b.tags.includes('targe'),
  'Martial Weapon': only(...MARTIAL), 'Martial Weapon Wand or Staff': only(...MARTIAL, 'wand', 'staff'), 'Martial Or Caster Weapon': isWeapon,
  'Wand or Staff': only('wand', 'staff'), 'Caster Weapon': only('wand', 'staff'),
  'One Hand Mace or Quarterstaff': only('one-hand-mace', 'quarterstaff'), 'Crossbow Bow or Spear': only('crossbow', 'bow', 'spear'),
  'Maces or Talisman': only('one-hand-mace', 'two-hand-mace', 'talisman'), 'Quarterstaff or Spear': only('quarterstaff', 'spear'),
  Sword: only('one-hand-sword', 'two-hand-sword'),
};
const slotOf = (name) => SLOTS[name] || only(name.toLowerCase().replace(/ /g, '-'));

export function buildPool({ read, LANGS, CLASS, norm, statNumber, stats, bases }) {
  // trade filters by wording within a group, and per filter: its text and position among same-worded ones
  const byKey = {};
  const filters = {}; // "e123" (group letter + stat number) → [enText, ruText, enPosition, ruPosition]
  // other wordings of a filter: "e123" → texts. The site has several for some, and the game's own can differ.
  const aliases = {};
  const alias = (key, text) => {
    const same = (t) => norm(t).replace(/ /g, '') === norm(text).replace(/ /g, '');
    if (!filters[key].slice(0, 2).some(same) && !aliases[key]?.some(same)) (aliases[key] ??= []).push(text);
  };
  LANGS.forEach((lang, li) => {
    for (const g of read(`${lang}-stats`).result) {
      const letter = GROUPS[g.id];
      if (!letter) continue;
      const seen = new Map(), keys = (byKey[letter] ??= new Map());
      for (const e of g.entries) {
        const text = e.text.replace(/\s+/g, ' ').trim(), id = letter === 'p' ? e.id.slice('pseudo.pseudo_'.length) : statNumber(e.id);
        const pos = seen.get(text) ?? 0;
        seen.set(text, pos + 1);
        const f = (filters[letter + id] ??= ['', '', 0, 0]);
        if (f[li]) { // stats with several options share a number
          if (!e.id.includes('|') && letter !== 'p') alias(letter + id, e.text.trim());
          continue;
        }
        f[li] = e.text.trim(); f[li + 2] = pos; // line breaks and double spaces kept: the site's search needs them
        if (lang === 'en') {
          const plain = text.replace(/ \(Local\)$/, ''), k = keyOf(plain);
          if (!keys.has(k)) keys.set(k, []);
          keys.get(k).push({ id, re: new RegExp(`^${esc(plain).replace(/\\\+#|#/g, `(${NUM})`)}$`, 'i') });
        }
      }
    }
  });

  let unmatched = 0;
  // Mod text + internal stat names → [{ id, ranges }] for the filters of one group.
  function parse(text, statNames, letter, { bare = false, label = '', ru = null } = {}) {
    const hashes = hashesOf(statNames), parts = [];
    // Worded differently on the site: found by the stat's number alone, and the game's wordings are kept.
    const byNumber = (line, ruLine) => {
      const id = ru != null && [...hashes].find((x) => filters[letter + x]);
      if (!id) return null;
      // "20% reduced" is -20 in an "increased" filter; the reader of items turns such words around itself
      const negate = /\b(reduced|less|slower)\b/i.test(line) && /\b(increased|more|faster)\b/i.test(filters[letter + id][0]);
      for (const t of [line, ruLine]) if (t && !negate) alias(letter + id, t.replace(new RegExp(NUM, 'g'), '#'));
      return { id, ranges: (line.match(new RegExp(NUM, 'g')) || []).map((x) => range(x, negate)) };
    };
    const ruLines = (ru || '').split('\n').map(clean);
    const one = (line) => {
      for (const [l, neg] of [[line, false], [line.replace(/\breduced\b/i, 'increased'), true], [line.replace(/\bless\b/i, 'more'), true]]) {
        if (neg && l === line) continue;
        const hits = (byKey[letter].get(keyOf(l)) || []).map((c) => ({ id: c.id, m: c.re.exec(l) })).filter((c) => c.m && (bare || c.m.length > 1));
        const hit = hits.find((c) => hashes.has(c.id)) || (hits.length === 1 ? hits[0] : null);
        if (hit) return { id: hit.id, ranges: hit.m.slice(1).map((x) => range(x, neg)) };
        if (hits.length) return null;
      }
      return null;
    };
    const lines = text.split('\n').map(clean), whole = lines.length > 1 && (one(lines.join(' ')) || byNumber(lines.join(' '), ruLines.join(' ')));
    if (whole) return [whole];
    for (const line of lines) {
      const part = one(line) || (lines.length === 1 && byNumber(line, ruLines.join(' ')));
      if (part) parts.push(part);
      else if (/\d/.test(line)) { unmatched++; if (process.env.VERBOSE) console.log('  ?', label, '|', line); }
    }
    return parts;
  }

  const parsed = [], corrupted = [];
  for (const mod of read('mods')) {
    const isCorrupted = mod.affix === 'corrupted';
    const parts = parse(mod.text, mod.stats, isCorrupted ? 'h' : 'e', { bare: isCorrupted, label: mod.type, ru: mod.ru });
    if (parts.length) (isCorrupted ? corrupted : parsed).push({ ...mod, parts, hybrid: mod.text.includes('\n') });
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
      if (!(des ? !['flask', 'tablet'].includes(base.domain) : mod.domain === base.domain) || !spawns(mod, tags)) continue;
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
      if (!n) { out.push(intern({ id, affix, kind, tiers: [] })); continue; } // "Map contains an additional Shrine"
      const inv = tiers.every((t) => t[1].every((r) => r[1] < 0));
      const uniq = [...new Map(tiers.map((t) => [JSON.stringify(t[1]), t])).values()];
      uniq.sort((a, b) => (sum(b[1]) - sum(a[1])) * (inv ? -1 : 1) || b[0] - a[0]);
      out.push(intern({ id, affix, kind, ...(tk[0] === '1' && { hybrid: 1 }), ...(inv && { inv: 1 }), tiers: uniq }));
    }
    return out.sort((a, b) => a - b);
  }

  // Values of one filter from several sources, best first. `named` keeps the source's name (runes).
  function ladder(id, kind, tiers) {
    const n = tiers[0][1].length;
    if (n > 2 || tiers.some((t) => t[1].length !== n)) return null;
    const inv = n > 0 && tiers.every((t) => t[1].every((r) => r[1] < 0));
    const uniq = n ? [...new Map(tiers.map((t) => [JSON.stringify(t[1]), t])).values()] : [];
    uniq.sort((a, b) => (sum(b[1]) - sum(a[1])) * (inv ? -1 : 1));
    return intern({ id, affix: '', kind, ...(inv && { inv: 1 }), tiers: uniq });
  }
  function collect(kind, items) {
    const by = new Map();
    for (const { parts, level, name } of items) for (const p of parts) {
      if (!by.has(p.id)) by.set(p.id, []);
      by.get(p.id).push([level || 0, p.ranges, ...(name ? [name] : [])]);
    }
    return [...by].map(([id, tiers]) => ladder(id, kind, tiers)).filter((i) => i != null);
  }
  const names = Object.fromEntries(LANGS.map((l) => [l, read(`${l}-bases`)]));
  const runes = [];
  for (const [key, a] of Object.entries(read('augments'))) for (const [slot, c] of Object.entries(a.categories)) {
    const name = [names.en[key]?.name || key, names.ru[key]?.name || names.en[key]?.name || key], label = name[0];
    const parts = [
      ...(c.stat_text || []).flatMap((x) => parse(x, c.stats || [], 'r', { bare: true, label })),
      ...(c.bonded_stat_text || []).flatMap((x) => parse(`Bonded: ${x}`, c.bonded_stats || [], 'r', { bare: true, label })),
    ];
    if (parts.length) runes.push({ fits: slotOf(slot), parts, level: a.level, name });
  }
  const implicits = read('implicits');
  const extrasFor = (base, cls) => {
    const tags = new Set(base.tags);
    return [
      ...collect('h', corrupted.filter((m) => m.domain === base.domain && spawns(m, tags))),
      ...collect('r', runes.filter((x) => x.fits(base, cls))),
    ].sort((a, b) => a - b);
  };
  const implicitsOf = (base) => collect('i', (base.implicits || []).map((k) => implicits[k]).filter(Boolean)
    .map((m) => ({ parts: parse(m.text, m.stats, 'i', { bare: true, label: base.name, ru: m.ru }), level: 0 })));

  // Bases with the same possible mods share a profile.
  const profiles = [], profIdx = new Map(), baseNames = [], seenNames = new Set();
  // ordinary bases first: radius and other special jewels must not name or lead a class
  const special = (b) => b.tags.includes('not_for_sale');
  for (const [key, base] of Object.entries(names.en).sort((a, b) => special(a[1]) - special(b[1]))) {
    const cls = CLASS[base.item_class], en = norm(base.name);
    if (!cls || bases[en] !== cls) continue; // not on the trade site
    const mods = modsFor(base), extra = extrasFor(base, cls), k = `${cls}|${mods}|${extra}`;
    if (!profIdx.has(k)) {
      const v = base.tags.map((t) => VARIANTS[t]).find(Boolean);
      profIdx.set(k, profiles.length);
      profiles.push({ cls, name: v || [base.name, names.ru[key].name], ...(v && { variant: 1 }), mods, extra, bases: 0 });
    }
    const i = profIdx.get(k);
    profiles[i].bases++;
    if (!seenNames.has(en)) { seenNames.add(en); baseNames.push([base.name, names.ru[key]?.name || base.name, i, implicitsOf(base)]); }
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

  // An affix can also be searched as fractured, desecrated or crafted, where the site has that filter.
  const used = new Set(ladders.flatMap((l) => ('ihr'.includes(l.kind) ? [l.kind] : ['e', 'd', 'f', 'm']).map((g) => g + l.id)));
  console.log(`pool: ${parsed.length} game mods, ${corrupted.length} corruptions, ${runes.length} rune effects, ${unmatched} lines without a trade filter`);
  return { filters: Object.fromEntries(Object.entries(filters).filter(([k]) => used.has(k) || k[0] === 'p')),
    aliases: Object.fromEntries(Object.entries(aliases).filter(([k]) => used.has(k))), ladders, profiles, bases: baseNames };
}
