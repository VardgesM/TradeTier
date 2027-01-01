import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tradeHash } from '../tools/trade-hash.mjs';
import { setItemData, resolveFamily, norm } from '../src/content/detect.mjs';
import { buildIndex } from '../src/content/stat-index.mjs';
import * as Pool from '../src/pool/pool.mjs';
import { parseItem } from '../src/pool/item.mjs';
import { itemFromResult, similarQuery } from '../src/pool/result-item.mjs';
import { itemFromPicture, readItem } from '../src/pool/picture.mjs';
import { tones, unframe } from '../src/ocr/tone.mjs';
import { decodeState, encodeState, gist } from '../src/bookmarks/state.mjs';
import { parseSets, exportText } from '../src/bookmarks/model.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const pool = read('../assets/pool.json'), tiers = read('../assets/tiers.json');
setItemData(tiers); Pool.setPool(pool, read('../assets/filters.json'));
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
      assert.ok(f[0] && f[1] && (l.tiers.length || !f[0].includes('#') || p.cls === 'tablet'), f[0]); // some mods have no number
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
  assert.ok(robe.mods.some((m) => m.letter === 'f' && m.filter?.en === 'Grants Skill: Withering Presence' && /Истощающее присутствие$/.test(m.text)));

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

test('an English item from the game', () => {
  const it = parseItem(readFileSync(new URL('./items/magic-boots.en.txt', import.meta.url), 'utf8'));
  assert.equal(it.base.names[0], 'Fortress Sabatons');
  assert.deepEqual(it.mods.map((m) => [m.filter.id, m.tier, m.value, m.floor]), [['2250533757', 2, 30, 30], ['3362812763', 1, 43, 38]]);
});

test('text read off pictures, with its mistakes, gives the right mods and numbers', () => {
  for (const c of read('./items/pictures.json')) {
    const p = itemFromPicture(c.read), it = parseItem(p.text);
    assert.ok(it.base.names.some((n) => norm(n) === norm(c.base)), c.base);
    assert.deepEqual(p.missed, []);
    assert.deepEqual(it.mods.map((m) => `${m.letter === 'i' ? 'implicit' : 'explicit'}.${m.filter.id}`), c.mods.map(([id]) => id));
    c.mods.forEach(([, text], i) => {
      const nums = (text.match(/\d+(\.\d+)?/g) || []).map(Number);
      if (nums.length && it.mods[i].value != null) assert.equal(Math.abs(it.mods[i].value), nums.reduce((a, b) => a + b) / nums.length, text);
    });
  }
  assert.equal(itemFromPicture('some words\n12 34\n'), null);
});

test('a picture of the detailed tooltip: kinds, ranges, wrapped lines, unknown lines, odd numbers', () => {
  const p = itemFromPicture(['Нечестивое облачение', 'Энергетический щит: 940', 'Очернённое Префикс "Неукротимая" (Уровень: 3) — Энергетический щит', '90(80-91)% увеличение', 'энергетического щита',
    'Суффикс "магмы" (Уровень: 2) — Огонь', '+390 к сопротивлению огню', 'Нечто совсем неизвестное 15 раз'].join('\n'));
  const it = parseItem(p.text);
  assert.deepEqual(it.mods.map((m) => [m.letter, m.value, m.floor, m.odd]), [['d', 90, 80, false], ['e', 390, it.mods[1].floor, true]]);
  assert.deepEqual(p.missed, ['Нечто совсем неизвестное 15 раз']);
});

test('game screenshots: marks beside the mods, colours, mods no base rolls today, noise', () => {
  for (const c of read('./items/screenshots.json')) {
    const p = itemFromPicture(c.read), it = parseItem(p.text);
    assert.equal(it.base?.names[0] ?? null, c.base);
    assert.deepEqual(it.mods.map((m) => [m.letter, m.value, m.filter.en]), c.mods);
    assert.deepEqual(p.missed.filter((l) => !/divine/i.test(l)), []);
  }
});

test('the other language is read when the base is unknown, and lends its name', async () => {
  const lines = (...l) => l.map((x) => [x, '']), asked = [];
  const reads = { ru: { head: ['Вову Вис'], lines: lines('Вову Вис', '+23% к сопротивлению огню', '+104 к максимуму маны') }, en: { head: ['RUBY RING'], lines: lines('RUBY RING', '+104 k MaKcHMyMy') } };
  const best = await readItem(async (l) => { asked.push(l); return reads[l]; }, ['ru', 'en']);
  assert.deepEqual(asked, ['ru', 'en']);
  assert.deepEqual(parseItem(best.text).mods.map((m) => m.letter + m.value), ['i23', 'e104']);
  assert.equal(parseItem(best.text).base.names[0], 'Ruby Ring');
});

test('what stands around the mods in pictures from the internet', () => {
  const mods = (...lines) => parseItem(itemFromPicture({ head: [], lines: lines.map((l) => (Array.isArray(l) ? l : [l, ''])) }).text).mods.map((m) => m.letter + m.value + ' ' + m.filter.en);
  // the kind of a mod written beside it, a range of one number, a property read with ";"
  assert.deepEqual(mods('Iron Ring', 'CRITICAL HIT CHANCE;.10.00%', 'IMPLICIT ADDS 1 TO 4 PHYSICAL DAMAGE TO ATTACKS !', '9 SUFFIX +23(21-24) TO INTELLIGENCE i', '8(12)% INCREASED CRITICAL DAMAGE BONUS PER POWER CHARGE U |'),
    ['i2.5 Adds # to # Physical Damage to Attacks', 'e23 # to Intelligence', 'e8 #% increased Critical Damage Bonus per Power Charge']);
  // Path of Building: notes, runes above the last "Bonded", what the allocated passive does, the comparison below
  assert.deepEqual(mods('Lunar Amulet', ['Allocates Conservative Casting', 'pale'], ['20% increased Mana Regeneration Rate', 'grey'], '+36 to maximum Energy Shield', '+20% to Maximum Quality (Not supported in PoB yet)', '(replacing Demon Gyre, Gold Ring)', '+30% to Cold Resistance'),
    ['hnull Allocates Conservative Casting', 'i36 # to maximum Energy Shield', 'e20 #% to Maximum Quality']);
  assert.deepEqual(mods('Warmonger Bow', ['+1 Suffix Modifier allowed', 'pale'], 'Bonded: 8% chance to gain an additional random Charge when you gain a Charge (Not', 'supported in PoB yet)', ['Bow Attacks fire an additional Arrow', 'pale'], '19% increased Attack Speed').map((m) => m.slice(0, 2)), ['r1', 'r8', 'r1', 'e1']);
  // a mod isn't joined with the word above it, nor taken for one with another number or another grant
  assert.deepEqual(mods('Emerald', 'JEWEL', '16% INCREASED EVASION RATING').map((m) => m.slice(0, 3)), ['e16']);
  assert.deepEqual(mods('Furtive Wraps', '3(1)% INCREASED ATTACK SPEED PER 20 DEXTERITY U'), ['e3 #% increased Attack Speed per 20 Dexterity']);
  assert.deepEqual(mods('Time-Lost Ruby', 'NOTABLE PASSIVE SKILLS IN RADIUS ALSO GRANT 3% INCREASED GLOBAL DEFENCES'), ['e3 Notable Passive Skills in Radius also grant #% increased Global Armour, Evasion and Energy Shield']);
});

test('frames are wiped off, letters stay', () => {
  const w = 400, g = new Uint8Array(w * 40).fill(255);
  g.fill(0, w * 10, w * 11); g.fill(0, w * 30 + 50, w * 30 + 90);
  unframe(g, w, 40);
  assert.equal(g.slice(w * 7, w * 14).every((x) => x === 255), true);
  assert.equal(g[w * 30 + 60], 0);
});

test('a noisy line is matched quickly', () => {
  const t = performance.now();
  itemFromPicture(`+20% to Fire Resistance\n${'| a - '.repeat(60)}7\n${'x y '.repeat(80)}`);
  assert.ok(performance.now() - t < 1500);
});

test('colours of lines', () => {
  const data = new Uint8ClampedArray([[136, 136, 255], [184, 218, 242], [162, 145, 97], [127, 127, 127]].flatMap((c) => Array.from({ length: 10 }, () => [...c, 255]).flat()));
  assert.deepEqual(tones({ data, width: 10 }, [0, 1, 2, 3].map((y) => [0, y, 10, y + 1])), ['', 'pale', 'gold', '']);
});

test('a tablet read off a game screenshot; the game words its mods unlike the site', () => {
  const it = parseItem(itemFromPicture(readFileSync(new URL('./items/tablet.ocr.txt', import.meta.url), 'utf8')).text);
  assert.equal(it.base.names[0], 'Breach Tablet');
  assert.deepEqual(it.mods.map((m) => [m.letter + m.filter.id, m.tier, m.value, m.odd]), [
    ['i2219129443', null, 6, false], ['e2895378479', 1, 20, false], ['e1276056105', 1, 32, false], [it.mods[3].letter + it.mods[3].filter.id, 1, 13, false], ['e3762913035', 1, 2, false]]);
  assert.match(it.mods[3].filter.en, /^Monsters have #% increased Effectiveness$/);
});

test('every tablet mod has a filter, and "reduced" ones are negative', () => {
  const mods = read('../tools/sources/mods.json').filter((m) => m.domain === 'tablet'), names = Object.values(read('../tools/sources/en-bases.json')).filter((b) => b.domain === 'tablet');
  let n = 0;
  const missing = new Set();
  for (const m of mods) {
    const base = names.find((b) => (m.spawn.find(([t]) => b.tags.includes(t))?.[1] ?? 0) > 0);
    if (!base) continue;
    for (const text of [m.text, m.ru]) {
      const line = text.replace(/\[([^\]|]*\|)?([^\]]*)\]/g, '$2').replace(/\((\d+)-(\d+)\)/g, '$2'), it = parseItem(`Rarity: Magic\n${base.name}\n--------\n${line}`);
      if (it.mods.length !== 1) { missing.add(m.type); continue; }
      assert.equal(it.mods[0].odd, false, line);
      if (/reduced|slower/.test(m.text)) assert.ok(it.mods[0].value < 0 && it.mods[0].tier === 1, line);
      n++;
    }
  }
  assert.deepEqual([...missing], []);
  assert.ok(n > 150, String(n));
});

test('newer mods: options in the wording, granted skills, special sources', () => {
  const item = (...lines) => parseItem(['Item Class: X', 'Rarity: Rare', ...lines].join('\n')).mods.map((m) => m.letter + m.value + ' ' + m.filter?.en);
  assert.deepEqual(item('Doom Beads', 'Lunar Amulet', '--------', 'Allocates Doomsayer (enchant)', '--------', '+20 to Strength'), ['hnull Allocates Doomsayer', 'e20 # to Strength']);
  assert.deepEqual(item('Ghoul Bliss', 'Time-Lost Ruby', '--------', 'Upgrades Radius to Large'), ['enull Upgrades Radius to Large']);
  assert.deepEqual(item('Doom Guard', 'Splintered Tower Shield', '--------', 'Grants Skill: Level 11 Raise Shield', '--------', '+20 to Strength'), ['k11 Grants Skill: Level # Raise Shield', 'e20 # to Strength']);
  const ru = parseItem('Редкость: Редкий\nУжас\nЛунный амулет\n--------\nАктивирует Предвестник рока (enchant)');
  assert.equal(ru.mods[0].filter.en, 'Allocates Doomsayer');
  const on = (base) => Pool.affixesOf([Pool.profileOfBase(base).index], 'e').map((a) => a.en);
  assert.ok(on('Gold Ring').includes('Minions deal #% increased Damage')); // the Genesis Tree
  assert.ok(on('Splintered Tower Shield').includes('Recover # Runic Ward when you Block')); // an alloy
  // the usual stat wins over the same words from a special source
  const bow = parseItem('Rarity: Rare\nX\nWarmonger Bow\n--------\n+350 to Accuracy Rating');
  assert.equal(bow.mods[0].filter.id, '691932474');
});

test('a search result as an item', () => {
  const line = (field, text, label = '') => ({ field: `stat.${field}`, text, label });
  const short = (it) => it.mods.map((m) => [m.letter + m.filter?.id, m.tiers.join('+'), m.value, m.floor, m.inverted]);
  const bow = itemFromResult({ names: ['Brimstone Guide', 'Gemini Bow'], rarity: 'rare', lines: [
    line('rune.stat_1509134228', '54% increased Physical Damage'),
    line('explicit.stat_1509134228', '145% increased Physical Damage', 'P3 [135—154]'),
    line('explicit.stat_1940865751', 'Adds 16 to 38 Physical Damage', 'P3 [16—24 to 28—42]'),
    line('explicit.stat_3639275092', '35% reduced Attribute Requirements', 'S1 [-35]'),
    line('desecrated.stat_3336890334', 'Adds 1 to 68 Lightning Damage', 'P5 [1—4 to 63—82]'),
    line('pseudo.pseudo_number_of_empty_prefix_mods', '1 Empty Prefix')] });
  assert.equal(bow.base.names[0], 'Gemini Bow');
  assert.deepEqual(short(bow), [['r1509134228', '', 54, 54, false], ['e1509134228', '3', 145, 135, false], ['e1940865751', '3', 27, 22, false],
    ['e3639275092', '1', -35, -35, true], ['d3336890334', '5', 34.5, 32, false]]);
  const mace = itemFromResult({ names: ['Кабаний промысел', 'Дубина из пня'], rarity: 'unique', lines: [
    line('explicit.stat_210067635', '10% снижение скорости атаки', '[-10]'), line('explicit.stat_2895144208', 'Накладывает увечье при критическом ударе', '[1]')] });
  assert.equal(mace.unique, true);
  assert.deepEqual(mace.mods.map((m) => m.value), [-10, null]);
  const sum = itemFromResult({ names: ['X', 'Gold Ring'], rarity: 'rare', lines: [line('explicit.stat_3299347043', '+100 to maximum Life', 'P4 [80—99] + S2 [10—12]')] });
  assert.deepEqual(short(sum), [['e3299347043', '4+2', 100, 90, false]]);

  const now = { status: { option: 'online' }, name: 'old', term: 'x', type: 'Bow', stats: [{ type: 'not', filters: [1] }], filters: { trade_filters: {} } };
  const q = similarQuery(bow, now);
  assert.deepEqual([q.status, q.name, q.term, q.type, q.filters], [{ option: 'online' }, undefined, undefined, 'Gemini Bow', { trade_filters: {} }]);
  assert.deepEqual(q.stats[1].value, { min: 2 });
  assert.deepEqual(q.stats[1].filters.map((f) => [f.id, f.value]), [['explicit.stat_1509134228', { min: 135 }], ['explicit.stat_1940865751', { min: 22 }],
    ['explicit.stat_3639275092', { max: -35 }], ['desecrated.stat_3336890334', { min: 32 }]]);
  const u = similarQuery(mace, null);
  assert.deepEqual([u.name, u.type, u.stats], ['Кабаний промысел', 'Дубина из пня', [{ type: 'and', filters: [] }]]);
  assert.equal(similarQuery(sum, null).stats.length, 1); // one affix: no need for a group of its own
});

test('a search in the address', async () => {
  // as the site itself wrote it
  const site = 'H4sIAAAAAAAACqtWKi5JLCktVrKqVsovKMnMz1OyUkrMq1Sq1QHLFCtZRVcrlVQWpILFU5R0lNIyc0pSi0ASsbWxtQADy6BQQQAAAA';
  assert.deepEqual(await decodeState(site), { status: { option: 'any' }, stats: [{ type: 'and', filters: [] }] });
  const q = { type: 'Золотое кольцо', stats: [] };
  assert.deepEqual(await decodeState(await encodeState(q)), q);
  assert.equal(await decodeState('pPwXdzYTm'), null);
  const f = { id: 'explicit.stat_1', value: { min: 5 } };
  assert.equal(gist({ type: 'A', stats: [{ type: 'and', filters: [] }, { type: 'count', value: { min: 1 }, filters: [{ ...f, disabled: false }] }] }), gist({ stats: [{ filters: [f] }], type: 'A' }));
  assert.notEqual(gist({ type: 'A', stats: [{ filters: [f] }] }), gist({ type: 'A', stats: [] }));
});
