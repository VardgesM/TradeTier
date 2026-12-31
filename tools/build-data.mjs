/*
 * Builds assets/tiers.json from tools/sources/ (see README, "Обновление данных"):
 *   tierfill-snapshot.json         tier ladders, from github.com/Sknoww/tierfill (MIT)
 *   {en,ru}-{stats,filters,items}.json   GGG's /api/trade2/data/* lists
 *   {en,ru}-bases.json, mods.json  RePoE, shrunk by tools/slim-sources.py
 * and assets/pool.json: which affixes, with which tiers, can roll on each base.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { norm } from '../src/content/detect.mjs';
import { statNumber } from '../src/content/stat-index.mjs';
import { buildPool } from './build-pool.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(`sources/${f}.json`, import.meta.url)));
const LANGS = ['en', 'ru'];

const CLASS = {
  Claw: 'claw', Dagger: 'dagger', 'One Hand Sword': 'one-hand-sword', 'One Hand Axe': 'one-hand-axe',
  'One Hand Mace': 'one-hand-mace', Spear: 'spear', Flail: 'flail', 'Two Hand Sword': 'two-hand-sword',
  'Two Hand Axe': 'two-hand-axe', 'Two Hand Mace': 'two-hand-mace', Warstaff: 'quarterstaff', Talisman: 'talisman',
  Bow: 'bow', Crossbow: 'crossbow', TrapTool: 'trap', Wand: 'wand', Sceptre: 'sceptre', Staff: 'staff',
  Helmet: 'helmet', 'Body Armour': 'body-armour', Gloves: 'gloves', Boots: 'boots', Quiver: 'quiver',
  TowerShield: 'shield', Targe: 'shield', CrestShield: 'shield', Shield: 'shield', Buckler: 'buckler', Focus: 'focus',
  Amulet: 'amulet', Ring: 'ring', Belt: 'belt', Jewel: 'jewel', LifeFlask: 'life-flask', ManaFlask: 'mana-flask',
  UtilityFlask: 'charm', TowerAugmentation: 'tablet',
};
const M1 = ['claw', 'dagger', 'one-hand-sword', 'one-hand-axe', 'one-hand-mace', 'spear', 'flail'];
const M2 = ['two-hand-sword', 'two-hand-axe', 'two-hand-mace', 'quarterstaff', 'talisman'];
const CASTER = ['wand', 'sceptre', 'staff'];
const CATEGORY = {
  weapon: [...M1, ...M2, ...CASTER, 'bow', 'crossbow', 'trap'], 'weapon.onemelee': M1, 'weapon.twomelee': M2,
  'weapon.claw': ['claw'], 'weapon.dagger': ['dagger'], 'weapon.onesword': ['one-hand-sword'],
  'weapon.oneaxe': ['one-hand-axe'], 'weapon.onemace': ['one-hand-mace'], 'weapon.spear': ['spear'],
  'weapon.flail': ['flail'], 'weapon.twosword': ['two-hand-sword'], 'weapon.twoaxe': ['two-hand-axe'],
  'weapon.twomace': ['two-hand-mace'], 'weapon.warstaff': ['quarterstaff'], 'weapon.talisman': ['talisman'],
  'weapon.ranged': ['bow', 'crossbow'], 'weapon.bow': ['bow'], 'weapon.crossbow': ['crossbow'],
  'weapon.caster': CASTER, 'weapon.wand': ['wand'], 'weapon.sceptre': ['sceptre'], 'weapon.staff': ['staff'],
  'weapon.trap': ['trap'],
  armour: ['helmet', 'body-armour', 'gloves', 'boots', 'quiver', 'shield', 'focus', 'buckler'],
  'armour.helmet': ['helmet'], 'armour.chest': ['body-armour'], 'armour.gloves': ['gloves'], 'armour.boots': ['boots'],
  'armour.quiver': ['quiver'], 'armour.shield': ['shield'], 'armour.towershield': ['shield'], 'armour.targe': ['shield'],
  'armour.crestshield': ['shield'], 'armour.focus': ['focus'], 'armour.buckler': ['buckler'],
  accessory: ['amulet', 'belt', 'ring'], 'accessory.amulet': ['amulet'], 'accessory.belt': ['belt'], 'accessory.ring': ['ring'],
  jewel: ['jewel'], flask: ['life-flask', 'mana-flask', 'charm'], 'flask.life': ['life-flask'],
  'flask.mana': ['mana-flask'], 'flask.charm': ['charm'], 'map.tablet': ['tablet'],
};

const texts = {}; // stat number → every EN/RU wording across explicit/fractured/desecrated
const cats = {};
const bases = {};
for (const lang of LANGS) {
  for (const g of read(`${lang}-stats`).result) {
    if (!['explicit', 'fractured', 'desecrated'].includes(g.id)) continue;
    for (const e of g.entries) {
      const set = ((texts[statNumber(e.id)] ??= {})[lang] ??= new Set());
      set.add(e.text.replace(/\s+/g, ' ').trim());
    }
  }
  const category = read(`${lang}-filters`).result.find((g) => g.id === 'type_filters').filters.find((f) => f.id === 'category');
  // [] = a known category that has no tiers, as opposed to "Any", which says nothing
  for (const o of category.option.options) if (o.id) cats[norm(o.text)] = CATEGORY[o.id] || [];

  const byName = new Map();
  for (const b of Object.values(read(`${lang}-bases`))) if (CLASS[b.item_class]) byName.set(norm(b.name), CLASS[b.item_class]);
  for (const g of read(`${lang}-items`).result) {
    if (!['accessory', 'armour', 'weapon', 'flask', 'jewel'].includes(g.id)) {
      for (const e of g.entries) bases[norm(e.type)] ??= byName.get(norm(e.type)) || 'other'; // waystones, relics…: no tiers
      continue;
    }
    for (const e of g.entries) {
      const type = byName.get(norm(e.type));
      if (type) bases[norm(e.type)] = type;
      else console.warn(`no item class for ${lang} base "${e.type}"`);
    }
  }
}

// The snapshot sometimes merges unrelated mods of one stat (e.g. a desecrated and a regular
// one) into a ladder that is not ordered by strength. Sort it and flag it as `mixed`.
function fixLadder(s) {
  const tiers = s.tiers.map((t) => ({ ...t, ranges: t.ranges.map((r) => [...r]) }));
  // Descending ranges like [25, 15] are "-25 to -15" with the minus signs lost by the scraper
  for (const t of tiers) t.ranges = t.ranges.map(([a, b]) => (a > b && b > 0 ? [-a, -b] : [a, b]));
  const inverted = s.inverted || tiers.every((t) => t.ranges.every(([, b]) => b < 0));
  const strength = (t) => t.ranges.reduce((x, r) => x + r[0] + r[1], 0) * (inverted ? -1 : 1);
  const mixed = tiers.some((t, i) => i && strength(t) > strength(tiers[i - 1]));
  if (mixed) tiers.sort((a, b) => strength(b) - strength(a)).forEach((t, i) => { t.tier = i + 1; });
  return { ...(inverted && { inverted }), ...(mixed && { mixed }), tiers };
}

const stats = [];
for (const s of Object.values(read('tierfill-snapshot').stats)) {
  if (!s.tradeStatId) continue; // no such filter on the trade site
  const ids = [s.tradeStatId, ...(s._tradeStatIdAlts || [])].map(statNumber);
  const all = LANGS.flatMap((l) => {
    const found = ids.flatMap((i) => [...(texts[i]?.[l] || [])]);
    if (!found.length) console.warn(`no ${l} text: ${s.display}`);
    return found;
  });
  stats.push({
    ids, texts: [...new Set(all)], affix: s.affix, types: s.types, ...fixLadder(s),
  });
}
const { rest, ...pool } = buildPool({ read, LANGS, CLASS, norm, statNumber, stats, bases });
writeFileSync(new URL('../assets/filters.json', import.meta.url), JSON.stringify(rest));
writeFileSync(new URL('../assets/pool.json', import.meta.url), JSON.stringify(pool));

// assets/tiers.json: one ladder per item class, for when the exact base isn't known.
const merged = new Map();
for (const cls of new Set(pool.profiles.map((p) => p.cls))) {
  const best = new Map();
  const rank = (l) => (l.kind === 'd' ? 0 : 2) + (l.hybrid ? 0 : 1);
  for (const p of pool.profiles.filter((x) => x.cls === cls)) for (const i of p.mods) {
    const l = pool.ladders[i], k = `${l.id}|${l.affix}`;
    if (!l.tiers.length) continue;
    if (!best.has(k) || rank(l) > rank(best.get(k))) best.set(k, l);
  }
  for (const l of best.values()) {
    const k = JSON.stringify([l.id, l.affix, l.tiers.map((t) => t[1])]);
    if (!merged.has(k)) {
      merged.set(k, {
        ids: [l.id], texts: [...new Set(LANGS.flatMap((g) => [...(texts[l.id]?.[g] || [])]))], affix: l.affix, types: [],
        ...(l.inv && { inverted: true }), ...(l.mixed && { mixed: true }), tiers: l.tiers.map(([ilvl, ranges], i) => ({ tier: i + 1, ilvl, ranges })),
      });
    }
    merged.get(k).types.push(cls);
  }
}
const ladders = [...merged.values()];
writeFileSync(new URL('../assets/tiers.json', import.meta.url), JSON.stringify({ stats: ladders, cats, bases }));
console.log(`${ladders.length} class ladders, ${Object.keys(cats).length} categories, ${Object.keys(bases).length} bases`);
console.log(`pool: ${pool.profiles.length} base profiles, ${pool.ladders.length} ladders`);
