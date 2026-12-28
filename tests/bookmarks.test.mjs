import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/bookmarks/model.mjs';

const link = (id, x = {}) => ({ id, kind: 'link', name: id, base: 'https://pathofexile2.com/ru/trade', realm: 'poe2', league: 'A B', state: `s-${id}`, snap: { props: [], groups: [] }, ...x });
const folder = (id, ...children) => ({ id, kind: 'folder', name: id, icon: '📁', open: false, children });
const ids = (l) => l.map((n) => (n.children ? [n.id, ids(n.children)] : n.id));

test('addresses round-trip on every supported site', () => {
  for (const u of ['https://pathofexile2.com/ru/trade/search/poe2/A%20B/H4s_-x', 'https://pathofexile2.com/trade/search/poe2/A%20B/H4s/live', 'https://ru.pathofexile.com/trade2/search/poe2/A%20B/Yb1', 'https://www.pathofexile.com/trade2/search/poe2/A%20B/Yb1']) {
    const p = M.parseUrl(u);
    assert.equal(M.buildUrl(p), u);
  }
  assert.equal(M.parseUrl('https://pathofexile2.com/ru/trade').state, null);
  assert.equal(M.parseUrl('https://pathofexile2.com/ru/trade/exchange/poe2/A/x'), null);
  assert.equal(M.parseUrl('https://pathofexile2.com/ru/news'), null);
  assert.equal(M.parseUrl('https://evil.example/trade/search/poe2/A/x'), null);
});

test('league: follows the open one unless pinned', () => {
  assert.match(M.buildUrl(link('a'), 'New'), /\/New\//);
  assert.match(M.buildUrl(link('a', { pinned: true }), 'New'), /\/A%20B\//);
  assert.match(M.buildUrl(link('a')), /\/A%20B\//);
});

test('moving nodes', () => {
  const t = [link('a'), folder('f', link('b'), folder('g')), link('c')];
  assert.ok(M.move(t, 'a', 'g', 'into'));
  assert.deepEqual(ids(t), [['f', ['b', ['g', ['a']]]], 'c']);
  assert.ok(M.move(t, 'c', 'b', 'before'));
  assert.deepEqual(ids(t), [['f', ['c', 'b', ['g', ['a']]]]]);
  assert.equal(M.move(t, 'f', 'g', 'into'), false);
  assert.ok(M.move(t, 'a', null));
  assert.deepEqual(ids(t), [['f', ['c', 'b', ['g', []]]], 'a']);
});

test('names', () => {
  const snap = { props: [{ label: 'Категория', value: 'Кольцо' }], groups: [{ filters: [{ text: '# к максимуму здоровья' }, { text: '#% к огню', off: true }] }] };
  assert.equal(M.autoName(' Андвариус  Золотое кольцо ', snap, 'x'), 'Андвариус Золотое кольцо');
  assert.equal(M.autoName('', snap, 'x'), 'Кольцо · к максимуму здоровья');
  assert.equal(M.autoName('', { props: [], groups: [] }, 'x'), 'x');
  assert.deepEqual([M.formatRange('5', ''), M.formatRange('', '-27'), M.formatRange('1', '2'), M.formatRange('3', '3'), M.formatRange('', '')], ['≥ 5', '≤ -27', '1 … 2', '= 3', '']);
});

test('history is unique, newest first and capped', () => {
  let hist = [];
  for (let i = 0; i < 60; i++) hist = M.addHistory(hist, link(`h${i}`));
  hist = M.addHistory(hist, link('h30'));
  assert.equal(hist.length, M.HISTORY_MAX);
  assert.equal(hist[0].id, 'h30');
  assert.equal(hist.filter((x) => x.id === 'h30').length, 1);
});

test('export/import keeps the tree and rejects hostile links', () => {
  const tree = [folder('f', link('a', { done: true })), link('b')];
  const back = M.parseImport(M.exportText(tree));
  assert.deepEqual(back.map((n) => n.name), ['f', 'b']);
  assert.equal(back[0].children[0].done, true);
  assert.notEqual(back[1].id, 'b');
  assert.equal(M.parseImport(M.exportText([link('x', { base: 'javascript:alert(1)//' }), link('y', { base: 'https://evil.example/trade' })])).length, 0);
  assert.throws(() => M.parseImport('{"tree":[]}'));
  assert.throws(() => M.parseImport('nope'));
});
