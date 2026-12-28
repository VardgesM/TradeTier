import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tradeHash } from '../tools/trade-hash.mjs';
import { setItemData, resolveFamily, norm } from '../src/content/detect.mjs';
import { buildIndex } from '../src/content/stat-index.mjs';
import * as Pool from '../src/pool/pool.mjs';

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
