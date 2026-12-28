import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildIndex, statNumber } from '../src/content/stat-index.mjs';
import { norm, setItemData, typeOfBase, typesOfCategory, resolveFamily } from '../src/content/detect.mjs';
import { templateToRegex, readRolls, parseLabels, parseRanges, sumLabelRanges, rollPercentile } from '../src/content/detect-tier.mjs';
import { computeFilter, computeAllTiers, computeThresholds } from '../src/tiers/compute.mjs';
import { isAffixSplit, buildCombinedFamily } from '../src/content/affix.mjs';
import { judge } from '../src/content/results.mjs';
import { detectLang, _strings } from '../src/i18n.mjs';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const data = read('../assets/tiers.json');
setItemData(data);
const index = buildIndex(data.stats);
const RU = { cold: 'Добавляет от # до # урона от холода', rarity: '#% повышение редкости найденных предметов', charges: '#% увеличение количества используемых зарядов' };
const get = (s) => index.get(norm(s));
const sel = (hit, entry, pick) => ({ entry, ids: hit.ids, regexes: [...hit.templates].map(templateToRegex), ...pick });

test('every ladder is reachable by its text in both languages', () => {
  const by = { en: {}, ru: {} };
  for (const l of ['en', 'ru']) for (const g of read(`../tools/sources/${l}-stats.json`).result) if (g.id === 'explicit') for (const e of g.entries) by[l][statNumber(e.id)] = e.text;
  for (const s of data.stats) for (const l of ['en', 'ru']) {
    const hit = get(by[l][s.ids[0]]);
    assert.ok(hit?.families.some((f) => f.tiers === s.tiers), `${l} ${s.texts[0]}`);
  }
});

test('every ladder is ordered best-first with sane ranges', () => {
  for (const s of data.stats) {
    const v = s.tiers.map((t) => t.ranges.flat().reduce((a, b) => a + b, 0) * (s.inverted ? -1 : 1));
    assert.ok(v.every((x, i) => !i || x <= v[i - 1]), s.texts[0]);
    assert.ok(s.tiers.every((t) => t.ranges.every(([a, b]) => a <= b)), s.texts[0]);
  }
});

test('RU and EN texts give the same minimums', () => {
  const ru = get(RU.cold), en = get('Adds # to # Cold Damage');
  assert.deepEqual(ru.families.map((f) => computeAllTiers(f)), en.families.map((f) => computeAllTiers(f)));
  assert.equal(computeFilter(ru.families[0], 1).min, (72 + 110) / 2);
});

test('every item in the search bar resolves to a type, in both languages', () => {
  for (const l of ['en', 'ru']) for (const g of read(`../tools/sources/${l}-items.json`).result) {
    if (!['accessory', 'armour', 'weapon', 'flask', 'jewel'].includes(g.id)) continue;
    for (const e of g.entries) assert.equal(typeOfBase(e.text || e.type), typeOfBase(e.type), e.text);
  }
  assert.equal(typeOfBase('Андвариус Золотое кольцо'), 'ring');
  assert.equal(typeOfBase('абвгд'), null);
});

test('categories in both languages', () => {
  for (const l of ['Двуручный меч', 'Two-Handed Sword']) assert.deepEqual(typesOfCategory(l), ['two-hand-sword']);
  assert.deepEqual(typesOfCategory('Любой самоцвет'), ['jewel']);
  const { families } = get(RU.cold);
  const r = resolveFamily(families, new Set(typesOfCategory('Двуручный меч')));
  assert.equal(r.ambiguous, false);
  assert.ok(r.family.types.includes('two-hand-sword'));
  assert.equal(resolveFamily(families, null).ambiguous, true);
});

test('strict is never looser than inclusive, and picks are ordered', () => {
  for (const s of index.values()) for (const f of s.families) for (const t of f.tiers) {
    const a = computeFilter(f, t.tier), b = computeFilter(f, t.tier, 'strict');
    if (f.inverted) assert.ok(b.max <= a.max); else assert.ok(b.min >= a.min, f.texts[0]);
  }
});

test('single-range percentiles: better is always higher, decimals survive', () => {
  for (const f of data.stats.filter((s) => s.tiers.length === 1)) {
    const v = computeThresholds(f).map((x) => x.min);
    const sorted = [...v].sort((a, b) => (f.inverted ? b - a : a - b));
    assert.deepEqual(v, sorted, f.texts[0]);
  }
  assert.deepEqual(computeThresholds({ inverted: true, tiers: [{ tier: 1, ranges: [[-30, -20]] }] }).map((x) => x.min), [-20, -22, -25, -27, -29, -30]);
  assert.equal(computeThresholds({ tiers: [{ tier: 1, ranges: [[0.2, 0.6]] }] })[2].min, 0.4);
});

test('result labels and ranges', () => {
  assert.deepEqual(parseLabels('P4 [80—99]', true), [{ affix: 'P', tier: 4, ranges: [[80, 99]] }]);
  assert.deepEqual(parseRanges('20—24 до 33—36'), [[20, 24], [33, 36]]);
  assert.deepEqual(parseRanges('-29—-27'), [[-29, -27]]);
  assert.deepEqual(parseRanges('1 to 33—36'), [[1, 1], [33, 36]]);
  assert.deepEqual(sumLabelRanges(parseLabels('P4 [8—11] + S2 [10—12]', true)), [[18, 23]]);
  assert.deepEqual(parseLabels('+86 to maximum LifeP4 [80—99]Robust (≥38)').map((l) => l.tier), [4]);
  assert.deepEqual(parseLabels('Adds 5 to 9'), []);
  assert.equal(rollPercentile([28], [[20, 30]]), 80);
  assert.equal(rollPercentile([-30], [[-30, -20]], true), 100);
});

test('rolls are read from Russian wording', () => {
  const re = [templateToRegex(RU.cold)];
  assert.deepEqual(readRolls('Добавляет от 55 до 83 урона от холода', re, 2), [55, 83]);
  assert.deepEqual(readRolls('28% уменьшение количества используемых зарядов', [templateToRegex(RU.charges)], 1), [28]);
  assert.deepEqual(readRolls('7,2 здоровья', [], 1), [7.2]);
  assert.equal(readRolls('1 2 3', [], 1), null);
});

test('verdicts', () => {
  const cold = get(RU.cold), f = cold.families[0];
  const s = sel(cold, f, { tier: 1, fill: 91 });
  assert.deepEqual(judge(s, 'Добавляет от 69 до 106 урона от холода', parseLabels('P2 [55—69 to 83—106]', true)), { off: true, tier: 'T2', q: 'high' });
  assert.equal(judge(s, 'Добавляет от 75 до 115 урона от холода', parseLabels('P1 [72—81 to 110—123]', true)).off, false);
  assert.equal(judge(s, 'Добавляет от 75 до 115 урона от холода', []), null);

  const ch = get(RU.charges), inv = ch.families[0];
  const r = judge(sel(ch, inv, { tier: 2, fill: computeFilter(inv, 2).max }), '31% уменьшение количества используемых зарядов', parseLabels('S1 [-32—-30]', true));
  assert.deepEqual(r, { off: false, tier: 'T1', q: 'mid' });
});

test('rarity uses the combined prefix+suffix ladder and compares totals', () => {
  const hit = get(RU.rarity);
  assert.ok(isAffixSplit(hit.families));
  const c = buildCombinedFamily(hit.families);
  const s = sel(hit, { ...c, isAveraged: false }, { tier: 1, fill: 40 });
  assert.equal(judge(s, '45% повышение редкости найденных предметов', parseLabels('P2 [20—25] + S2 [18—22]', true)).off, false);
  assert.equal(judge(s, '19% повышение редкости найденных предметов', parseLabels('S2 [18—22]', true)).off, true);
});

test('Russian leech wording shared by two stats keeps both', () => {
  const hit = get('#% физического урона от атак похищается в виде здоровья');
  assert.equal(new Set(hit.families.map((f) => f.ids[0])).size, 2);
  assert.equal(isAffixSplit(hit.families), false);
});

test('language detection and complete translations', () => {
  assert.equal(detectLang('pathofexile2.com', '/ru/trade/search'), 'ru');
  assert.equal(detectLang('ru.pathofexile.com', '/trade2/search'), 'ru');
  assert.equal(detectLang('pathofexile2.com', '/trade', 'en', '+ Add Stat Filter'), 'en');
  assert.equal(detectLang('pathofexile2.com', '/trade', '', '+ Добавить фильтр свойств'), 'ru');
  assert.deepEqual(Object.keys(_strings.ru), Object.keys(_strings.en));
});
