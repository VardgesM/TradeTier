import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tradeHash } from '../tools/trade-hash.mjs';
import { setItemData, resolveFamily, norm } from '../src/content/detect.mjs';
import { buildIndex } from '../src/content/stat-index.mjs';
import * as Pool from '../src/pool/pool.mjs';
import { parseItem } from '../src/pool/item.mjs';
import { parseSets, exportText } from '../src/bookmarks/model.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const pool = read('../assets/pool.json'), tiers = read('../assets/tiers.json');
setItemData(tiers); Pool.setPool(pool);
const index = buildIndex(tiers.stats);
const on = (base) => Pool.affixesOf([Pool.profileOfBase(base).index]);
const has = (base, re) => on(base).some((a) => re.test(a.en));
const LIFE = '3299347043', EVASION = '53045048', ARMOUR = '3484657501';

test('trade stat numbers follow from the game stat names', () => {
  assert.equal(tradeHash(['base_maximum_life']), LIFE);
  assert.equal(tradeHash(['local_critical_strike_chance_+%']), '2375316951');
  assert.equal(tradeHash(['critical_strike_chance_+%']), '587431675');
});

test('bases roll only their own affixes', () => {
  const ids = (b) => new Set(on(b).map((a) => a.id));
  assert.ok(ids('Stocky Mitts').has(ARMOUR) && !ids('Stocky Mitts').has(EVASION));
  assert.ok(ids('Gauze Wraps').has(EVASION) && !ids('Gauze Wraps').has(ARMOUR));
  assert.ok(!has('Gold Ring', /Movement Speed$/));
  assert.ok(Pool.profilesOf('boots').every((p) => Pool.affixesOf([p.i]).some((a) => /^#% increased Movement Speed$/.test(a.en))));
});

test('bases are found in both languages, also behind a unique name', () => {
  assert.equal(Pool.profileOfBase('Золотое кольцо').index, Pool.profileOfBase('Gold Ring').index);
  assert.deepEqual(Pool.profileOfBase('Андвариус Золотое кольцо').unique, true);
  assert.equal(Pool.profileOfBase('Gold Ring').unique, false);
  assert.equal(Pool.profileOfBase('абвгд'), null);
});

test('unknown combinations give no tiers', () => {
  const life = index.get(norm('# to maximum Life'));
  const { index: ring } = Pool.profileOfBase('Gold Ring');
  assert.ok(Pool.familyOn(ring, life.ids, false));
  assert.equal(Pool.familyOn(ring, new Set([EVASION]), false), null);
  assert.equal(resolveFamily(life.families, new Set(['wand'])).family, null);
  assert.equal(resolveFamily(life.families, new Set()).family, null);
  assert.ok(resolveFamily(life.families, new Set(['shield'])).family);
  assert.ok(resolveFamily(life.families, null).family);
});

test('every pool affix is addable: texts, tiers, no repeated wording within a base', () => {
  for (const p of pool.profiles) {
    const seen = new Map();
    for (const i of p.mods) {
      const l = pool.ladders[i], f = Pool.filterOf(l), k = `${l.kind === 'd'}${f[1]}`;
      assert.ok(f[0] && f[1] && l.tiers.length);
      assert.ok(!seen.has(k) || seen.get(k) === l.id, k);
      seen.set(k, l.id);
    }
  }
});

test('kinds of filters: fractured, desecrated, crafted, implicit, corruption, runes', () => {
  const at = (base, letter) => { const b = Pool.profileOfBase(base); return Pool.affixesOf([b.index], letter, b.entry); };
  assert.ok(at('Gold Ring', 'f').some((a) => a.id === LIFE && a.letter === 'f' && a.tiers));
  assert.ok(at('Gold Ring', 'd').some((a) => a.kind === 'd') && at('Gold Ring', 'd').every((a) => a.letter === 'd'));
  assert.ok(at('Gold Ring', 'm').every((a) => !a.tiers)); // crafted values are unknown
  assert.deepEqual(at('Gold Ring', 'i').map((a) => a.en), ['#% increased Rarity of Items found']);
  assert.ok(at('Gold Ring', 'h').length > 5);
  assert.equal(at('Gold Ring', 'r').length, 0); // rings have no sockets
  const str = at('Stocky Mitts', 'r').find((a) => a.en === '# to Strength');
  assert.equal(Pool.runeNames(str.index).length, Pool.familyOfLadder(str.index).tiers.length);
  assert.ok(Pool.runeNames(str.index).every((n) => n[0] && n[1]));
});

test('a filter is recognised by its wording in either language', () => {
  for (const x of ['# к максимуму здоровья', '# to maximum Life']) assert.ok(Pool.idsOfText('f', x).has(LIFE), x);
  assert.equal(Pool.idsOfText('e', 'абвгд').size, 0);
});

test('pseudo filters are listed for any base and recognised by their text', () => {
  const list = Pool.pseudoList(), find = (id) => list.find((a) => a.id === id);
  assert.equal(find('total_life').affix, 'sums');
  assert.equal(find('number_of_empty_prefix_mods').affix, 'counts');
  for (const a of list) for (const l of ['en', 'ru']) assert.ok(Pool.idsOfText('p', a[l]).has(a.id), a[l]);
});

test('items copied in the game become filters with tiers', () => {
  const item = (name) => parseItem(readFileSync(new URL(`./items/${name}.ru.txt`, import.meta.url), 'utf8'));
  const row = (it, letter, re) => it.mods.find((m) => m.letter === letter && re.test(m.filter?.en));
  const robe = item('rare-robe');
  assert.deepEqual([robe.rarity, robe.base.names[0]], ['rare', 'Vile Robe']);
  const shield = row(robe, 'e', /^# to maximum Energy Shield \(Local\)$/); // flat + hybrid, the search adds them up
  assert.deepEqual([shield.tiers, shield.value, shield.floor], [[1, 1], 121, 117]);
  assert.equal(row(robe, 'd', /increased Energy Shield/).floor, 80);
  assert.equal(row(robe, 'm', /Lightning Resistance/).tiers[0], 3);
  assert.ok(robe.mods.some((m) => m.letter === 'f' && !m.filter && /Истощающее присутствие$/.test(m.text)));

  const gloves = item('magic-gloves');
  assert.equal(gloves.base.names[0], 'Vaal Mitts');
  assert.deepEqual(gloves.mods.map((m) => m.floor), [26.5, 2]);

  const unique = item('unique-gloves');
  assert.ok(unique.unique && unique.name === 'Власть Доэдре Сшитые перчатки');
});

test('plain Ctrl+C text: the tier is worked out from the roll', () => {
  const it = parseItem('Item Class: Rings\nRarity: Rare\nDoom Loop\nGold Ring\n--------\nItem Level: 80\n--------\n10% increased Rarity of Items found (implicit)\n--------\n+101 to maximum Life\n15% reduced Attribute Requirements\n+20% to Cold Resistance (fractured)\n--------\nCorrupted');
  assert.deepEqual(it.mods.map((m) => m.letter), ['i', 'e', 'e', 'f']);
  const [, life, req] = it.mods;
  assert.ok(life.tiers.length === 1 && life.floor <= 101 && life.floor > 80);
  assert.ok(req.inverted && req.value === -15);
  assert.equal(parseItem('some text'), null);
});

test('sets survive export and import, unknown kinds do not', () => {
  const set = { kind: 'count', name: 'x', min: '1', max: '', filters: [{ letter: 'f', id: LIFE, en: 'a', ru: 'b', pos: { en: 0, ru: 0 }, min: '5', max: '', weight: '', tier: 'T1' }] };
  const [back, ...rest] = parseSets(exportText([], [set, { kind: 'evil', filters: [] }]));
  assert.equal(rest.length, 0);
  const { id, ...same } = back;
  assert.deepEqual(same, set);
});
