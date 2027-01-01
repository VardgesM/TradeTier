/* "Affixes" tab: what the chosen base can roll. Clicking an affix or tier adds it to the search. */
import { t, getLang, typeName } from '../i18n.mjs';
import { norm, detectTypes, pickedItem } from '../content/detect.mjs';
import { computeAllTiers, computeThresholds, isSingleRange } from '../tiers/compute.mjs';
import * as Pool from './pool.mjs';
import * as Site from './site.mjs';
import { createItemView } from './item-view.mjs';
import { createSetsView } from './sets-view.mjs';

const num = (v) => String(Math.round(v * 100) / 100);
const span = (ranges) => ranges.map(([a, b]) => (a === b ? num(a) : `${num(a)}–${num(b)}`)).join(' / ');
const SECTIONS = [['prefix', 'n'], ['suffix', 'n'], ['prefix', 'd'], ['suffix', 'd'], ['prefix', 's'], ['suffix', 's']];
const KINDS = ['e', 'f', 'd', 'm', 'i', 'h', 'r', 'p'];
const range = (min, max) => [min && `≥ ${min}`, max && `≤ ${max}`].filter(Boolean).join(' ');

export function createPoolView({ h, toast, sets }) {
  let variant = null;   // profile picked with the chips, for a class whose bases differ
  let kind = 'e';       // which kind of filter to list and add
  let picked = null;    // group of filters chosen to add to, when the search has several
  let adding = false;   // the list of group kinds is open
  let query = '', openRow = null, busy = false, lastSig = null;

  const baseInput = h('input', { type: 'text', class: 'field', autocomplete: 'off', role: 'combobox', 'aria-expanded': 'false' });
  const baseList = h('div', { class: 'suggest', hidden: true });
  const chips = h('div', { class: 'chips' });
  const kinds = h('div', { class: 'chips kinds', role: 'group' });
  // What the tab shows instead of the affix list: '' | 'item' (a pasted item) | 'sets'
  let mode = '';
  const setMode = (m) => { mode = mode === m ? '' : m; lastSig = null; render(); if (mode === 'item') itemView.focus(); };
  const tools = h('div', { class: 'chips tools' });
  const find = h('input', { type: 'search', class: 'field' });
  const body = h('div', { class: 'list affixes' });
  const root = h('div', { class: 'pool' }, h('div', { class: 'pool-top' }, h('div', { class: 'combo' }, baseInput, baseList), tools, chips, kinds, find), body);

  // What the page searches for: an exact base, or a class.
  function context() {
    const item = pickedItem(), base = Pool.profileOfBase(item);
    if (base) return { item, unique: base.unique, cls: Pool.profile(base.index).cls, indexes: [base.index], entry: base.entry };
    const types = [...(detectTypes() || [])];
    if (types.length !== 1) return { item, cls: null, none: !!item || (!!detectTypes() && !types.length) };
    const all = Pool.profilesOf(types[0]);
    if (!all.length) return { item, cls: null, none: true };
    const narrow = all.find((p) => p.i === variant);
    return { item: '', cls: types[0], all, indexes: narrow ? [narrow.i] : all.map((p) => p.i) };
  }

  const langs = () => (getLang() === 'ru' ? ['ru', 'en'] : ['en', 'ru']);
  const li = () => (getLang() === 'ru' ? 1 : 0);

  async function run(fn) {
    if (busy) return;
    busy = true; root.classList.add('busy');
    try { if (!await fn()) toast(t('afFail')); } catch (e) { console.error('[TradeTier]', e); toast(t('afFail')); }
    busy = false; root.classList.remove('busy');
    lastSig = null;
    render();
  }

  // ── base picker ─────────────────────────────────────────────────────────
  function suggest() {
    const q = baseInput.value, lang = li();
    const hits = q.trim() ? Pool.baseList().filter((b) => Pool.matches(b[lang], q)).slice(0, 40) : [];
    const cls = Pool.classes().filter((c) => !q.trim() || Pool.matches(typeName(c), q));
    const option = (label, note, pick) => h('button', { type: 'button', onclick: () => { closeSuggest(); pick(); } }, label, note && h('small', {}, note));
    baseList.replaceChildren(
      ...cls.map((c) => option(typeName(c), t('afClass'), () => pickClass(c))),
      ...hits.map((b) => option(b[lang], typeName(Pool.profile(b[2]).cls), () => run(() => Site.setBase([b[lang], b[1 - lang]])))));
    if (!baseList.children.length) baseList.append(h('div', { class: 'empty' }, t('afNothing')));
    baseList.hidden = false;
    baseInput.setAttribute('aria-expanded', 'true');
  }
  function closeSuggest() {
    baseList.hidden = true;
    baseInput.setAttribute('aria-expanded', 'false');
    lastSig = null; render();
  }
  function pickClass(cls) {
    variant = null;
    run(async () => {
      // an item in the search bar outranks the category
      if (pickedItem() && !await Site.clearItem()) return false;
      return Site.setCategory(cls);
    });
  }
  baseInput.addEventListener('focus', () => { baseInput.select(); baseInput.value = ''; suggest(); });
  baseInput.addEventListener('input', suggest);
  root.addEventListener('focusout', (e) => {
    if (!baseList.hidden && !e.relatedTarget?.closest?.('.combo')) closeSuggest();
  });
  baseList.addEventListener('mousedown', (e) => e.preventDefault()); // keep the focus while clicking
  baseInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); baseInput.blur(); }
    else if (e.key === 'Enter') baseList.querySelector('button')?.click();
    else if (e.key === 'ArrowDown') { e.preventDefault(); baseList.querySelector('button')?.focus(); }
  });
  baseList.addEventListener('keydown', (e) => {
    const to = { ArrowDown: 'nextElementSibling', ArrowUp: 'previousElementSibling' }[e.key];
    if (to) { e.preventDefault(); (e.target[to] || baseInput).focus(); }
    else if (e.key === 'Escape') { e.stopPropagation(); closeSuggest(); }
  });
  find.addEventListener('input', () => { query = find.value; lastSig = null; render(); });

  // ── affix rows ──────────────────────────────────────────────────────────
  // The group the list works with. The choice is dropped once the set of groups changes.
  const keyOf = (groups) => groups.map((g) => g.name).join('|');
  function target(groups = Site.groups()) {
    const g = picked?.key === keyOf(groups) && groups[picked.n];
    return g && !g.off ? g : Site.mainGroup(groups);
  }
  const choose = (el) => {
    const groups = Site.groups(), n = groups.findIndex((g) => g.el === el);
    picked = n < 0 ? null : { n, key: keyOf(groups) };
  };
  const addGroup = (k) => run(async () => { const el = await Site.addGroup(k); adding = false; choose(el); return !!el; });
  const env = {
    h, toast, run, langs, choose, target, sets,
    context: () => context(), redraw: () => { lastSig = null; render(); }, close: () => { mode = ''; lastSig = null; render(); },
  };
  const itemView = createItemView(env), setsView = createSetsView(env);
  const pictureIn = (data) => [...(data?.files || [])].find((f) => f.type.startsWith('image/'));
  const openPicture = (file) => { closeSuggest(); mode = 'item'; lastSig = null; itemView.loadPicture(file); };
  root.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  root.addEventListener('drop', (e) => {
    const picture = pictureIn(e.dataTransfer);
    if (picture) { e.preventDefault(); openPicture(picture); }
  });
  // On the whole page: once an item is shown, the focus is no longer in the panel.
  document.addEventListener('paste', (e) => {
    if (!root.getClientRects().length) return; // the tab isn't open
    const path = e.composedPath();
    if (!path.includes(root) && path[0].closest?.('input, textarea, [contenteditable]')) return; // the site's own field
    const picture = pictureIn(e.clipboardData);
    if (picture) { e.preventDefault(); openPicture(picture); return; }
    const text = e.clipboardData?.getData('text/plain') || '';
    if (!/^-{6,}$/m.test(text)) return; // an ordinary paste into a field
    e.preventDefault();
    closeSuggest();
    if (itemView.load(text)) { mode = 'item'; lastSig = null; render(); } else toast(t('itBad'));
  });

  // Moves every active filter of the active groups to the next tier, weaker (-1) or better (1).
  function shift(dir) {
    const ctx = context(), active = new Set(Site.groups().filter((g) => !g.off).map((g) => g.el));
    let moved = 0;
    for (const f of Site.selected()) {
      if (f.off || !active.has(f.group) || !'efdm'.includes(f.letter || '-')) continue;
      const ladder = Pool.ladderFor(ctx.indexes, f.ids, f.letter === 'd'), side = ladder?.inverted ? 'max' : 'min';
      if (!ladder || f[side] === '') continue;
      const steps = (isSingleRange(ladder) ? computeThresholds(ladder).map((o) => o.min) : computeAllTiers(ladder).map((o) => o[side]));
      const up = (dir > 0) !== ladder.inverted, now = Number(f[side]);
      const next = steps.filter((v) => (up ? v > now : v < now)).sort((a, b) => (up ? a - b : b - a))[0];
      if (next === undefined) continue;
      Site.setNumbers(f.row, { [side]: num(next) });
      moved++;
    }
    if (!moved) toast(t(dir > 0 ? 'afTop' : 'afBottom'));
    lastSig = null; render();
  }
  function add(a, family, value) {
    run(() => Site.addStat(a, langs(), value, family.inverted, target()?.el));
  }

  // Everything in the current search, also what this base's list doesn't have.
  function selectedBlock(filters, groups, into) {
    if (!groups.length) return [];
    const row = (f, n) =>
      h('div', { class: `picked${f.off || groups.find((g) => g.el === f.group)?.off ? ' off' : ''}` },
        h('b', {}, f.tier),
        h('span', { class: 'x' }, f.text, f.letter !== 'e' && h('small', {}, ` ${f.letter ? t(`kind_${f.letter}`).toLowerCase() : f.label}`)),
        h('span', { class: 'v' }, range(f.min, f.max)),
        h('button', {
          type: 'button', class: 'rm', title: t('afRemove'), 'aria-label': `${t('afRemove')}: ${f.text}`,
          onclick: () => run(() => { let done = false; return Site.removeStats((x) => { // just this one, found by its place
            if (done) return false;
            done = Site.selected().findIndex((y) => y.row === x.row) === n && x.text === f.text;
            return done;
          }); }),
        }, '×'));
    const head = (g, i, empty) => h('div', { class: 'group-row' }, h('button', {
      type: 'button', class: 'group', disabled: g.off, 'aria-pressed': String(g === into), title: t(g.off ? 'afGroupOff' : 'afGroupTip'),
      onclick: () => { picked = { n: i, key: keyOf(groups) }; lastSig = null; render(); },
    }, h('span', {}, `${g.name} ${range(g.min, g.max)}`), h('small', {}, g.off ? t('afGroupOff') : g === into ? t('afGroupHere') : '')),
    empty && h('button', { type: 'button', class: 'rm', title: t('afGroupRemove'), 'aria-label': t('afGroupRemove'), onclick: () => run(() => Site.removeGroup(g.el)) }, '×'));
    const rows = filters.map((f, n) => [f, row(f, n)]);
    return [h('h4', { class: 'with-btn' }, h('span', {}, t('afSelected'), h('span', { class: 'dim' }, ` ${filters.length}`)),
      filters.length > 0 && h('button', { type: 'button', class: 'shift', title: t('afSofterTip'), onclick: () => shift(-1) }, t('afSofter')),
      filters.length > 0 && h('button', { type: 'button', class: 'shift', title: t('afStricterTip'), onclick: () => shift(1) }, t('afStricter')),
      h('button', { type: 'button', class: 'add-group', 'aria-expanded': String(adding), onclick: () => { adding = !adding; lastSig = null; render(); } }, t('afGroupAdd'))),
      adding && h('div', { class: 'chips new-group' }, ...Object.keys(Site.GROUPS).map((k) =>
        h('button', { type: 'button', title: t(`groupTip_${k}`), onclick: () => addGroup(k) }, t(`group_${k}`)))),
      ...(groups.length < 2 ? rows.map(([, el]) => el)
        : groups.flatMap((g, i) => {
          const own = rows.filter(([f]) => f.group === g.el).map(([, el]) => el);
          return [head(g, i, !g.el.querySelector('.filter.full-span')), ...own];
        }))].filter(Boolean);
  }

  function affixRow(a, filters) { // `filters` of the target group
    const f = Pool.familyOfLadder(a.index), single = isSingleRange(f), isOpen = openRow === a.index;
    const mine = filters.find((x) => Site.isFor(x, a)), on = !!mine;
    const head = h('div', { class: `affix${on ? ' on' : ''}` },
      h('button', { type: 'button', class: 'main', title: t(on ? 'afRemove' : 'afAdd'), 'aria-pressed': String(on),
        onclick: () => (on ? run(() => Site.removeStats((x) => x.group === mine.group && Site.isFor(x, a))) : add(a, f, null)) },
        h('span', { class: 'plus' }, on ? '✓' : '+'),
        h('span', { class: 'x' }, a[getLang()], a.hybrid && h('small', {}, ` ${t('afHybrid')}`))),
      a.tiers && h('button', {
        type: 'button', class: 'tiers', 'aria-expanded': String(isOpen), title: t('afTiers'),
        onclick: () => { openRow = isOpen ? null : a.index; lastSig = null; render(); },
      }, single ? span(f.tiers[0].ranges) : a.letter === 'r' ? `${span(f.tiers.at(-1).ranges)}…${span(f.tiers[0].ranges)} ▾` : `${t('T')}1–${f.tiers.length} ${isOpen ? '▴' : '▾'}`));
    if (!isOpen || !a.tiers) return head;
    const runes = a.letter === 'r' && Pool.runeNames(a.index);
    const rows = runes ? computeAllTiers(f).map((o, i) => [null, f.inverted ? o.max : o.min, runes[i][li()], o.ilvl ? t('afLevel', { n: o.ilvl }) : ''])
      : single
      ? computeThresholds(f).reverse().map((o) => [o.pct === 0 ? t('worst') : o.pct === 1 ? t('best') : o.label, o.min, '', ''])
      : computeAllTiers(f).map((o) => [`${t('T')}${o.tier}`, f.inverted ? o.max : o.min, span(o.ranges), o.ilvl ? t('afLevel', { n: o.ilvl }) : '']);
    return h('div', {}, head, h('div', { class: `ladder${runes ? ' named' : ''}` }, ...rows.map(([name, value, note, lvl]) =>
      h('button', { type: 'button', class: mine && (f.inverted ? mine.max : mine.min) === num(value) && 'cur', onclick: () => add(a, f, value) },
        name && h('b', {}, name), h('span', {}, `${f.inverted ? '≤' : '≥'} ${num(value)}`), h('span', { class: 'dim' }, note), h('span', { class: 'dim lvl' }, lvl)))));
  }

  // Pseudo filters have no tiers: the number is the user's own.
  function pseudoRow(a, filters) {
    const mine = filters.find((x) => Site.isFor(x, a)), on = !!mine;
    return h('div', { class: `affix${on ? ' on' : ''}` },
      h('button', { type: 'button', class: 'main', title: t(on ? 'afRemove' : 'afAdd'), 'aria-pressed': String(on),
        onclick: () => (on ? run(() => Site.removeStats((x) => x.group === mine.group && Site.isFor(x, a))) : add(a, {}, null)) },
        h('span', { class: 'plus' }, on ? '✓' : '+'), h('span', { class: 'x' }, a[getLang()])),
      h('input', { type: 'number', step: 'any', class: 'field min', placeholder: t('afMin'), 'aria-label': `${t('afMin')}: ${a[getLang()]}`, value: mine?.min || '',
        onchange: (e) => { if (on || e.target.value) add(a, {}, e.target.value); } }));
  }

  function render() {
    if (busy) return;
    const ctx = context(), filters = Site.selected(), groups = Site.groups(), into = target(groups);
    const inTarget = filters.filter((f) => f.group === into?.el);
    const sig = JSON.stringify([getLang(), ctx.item, ctx.cls, ctx.indexes, ctx.none, query, openRow, kind, mode, mode === 'sets' && sets.list().map((s) => s.id), filters.map(({ row, ids, group, ...f }) => [f, groups.findIndex((g) => g.el === group)]),
      groups.map(({ el, ...g }) => [g, el === into?.el])]);
    if (sig === lastSig) return; // nothing changed: keep focus and scroll
    lastSig = sig;
    baseInput.placeholder = t('afBase'); baseInput.setAttribute('aria-label', t('afBase'));
    find.placeholder = t('afFind'); find.setAttribute('aria-label', t('afFind'));
    if (baseList.hidden) baseInput.value = ctx.item || (ctx.cls ? typeName(ctx.cls) : '');

    // Bases of a class differ by defence type (armour) or are single items (jewels)
    const narrow = (ctx.all || []).filter((p) => p.variant || p.cls === 'jewel');
    chips.hidden = narrow.length < 2;
    chips.replaceChildren(...(chips.hidden ? [] : [null, ...narrow]).map((p) => h('button', {
      type: 'button', 'aria-pressed': String(p ? p.i === variant : !narrow.some((x) => x.i === variant)),
      onclick: () => { variant = p?.i ?? null; lastSig = null; render(); },
    }, p ? p.name[li()] : t('afAll'))));

    const byKind = Object.fromEntries(KINDS.map((k) => [k, k === 'p' ? Pool.pseudoList() : ctx.cls ? Pool.affixesOf(ctx.indexes, k, ctx.entry) : []]));
    if (!byKind[kind].length) kind = 'e';
    const pseudo = kind === 'p';
    tools.replaceChildren(...[['item', 'itOpen'], ['sets', 'stOpen']].map(([m, key]) =>
      h('button', { type: 'button', 'aria-pressed': String(mode === m), onclick: () => setMode(m) }, t(key))));
    find.hidden = !ctx.cls && !pseudo; kinds.hidden = false;
    kinds.setAttribute('aria-label', t('afKind'));
    kinds.replaceChildren(...KINDS.filter((k) => byKind[k].length).map((k) => h('button', {
      type: 'button', 'aria-pressed': String(k === kind), title: t(`kindTip_${k}`),
      onclick: () => { kind = k === kind && !ctx.cls ? 'e' : k; openRow = null; lastSig = null; body.scrollTop = 0; render(); },
    }, t(`kind_${k}`))));

    if (mode) {
      chips.hidden = kinds.hidden = find.hidden = true;
      body.replaceChildren(...(mode === 'item' ? itemView.render() : [...setsView.render(into), ...selectedBlock(filters, groups, into)]));
      return;
    }
    if (!ctx.cls && !pseudo) {
      body.replaceChildren(...selectedBlock(filters, groups, into), h('div', { class: 'empty' }, t(ctx.none ? 'afUnknown' : 'afPick')));
      return;
    }
    const scroll = body.scrollTop;
    const list = byKind[kind].filter((a) => !query.trim() || Pool.matches(a[getLang()], query))
      .sort((a, b) => (pseudo ? 0 : a[getLang()].localeCompare(b[getLang()]))); // pseudo: the site's order
    body.replaceChildren(...selectedBlock(filters, groups, into), ctx.unique && !pseudo ? h('div', { class: 'empty' }, t('afUnique')) : '');
    if ('ihr'.includes(kind)) body.append(h('h4', {}, t(`kindTip_${kind}`), h('span', { class: 'dim' }, ` ${list.length}`)), ...list.map((a) => affixRow(a, inTarget)));
    if (pseudo) for (const s of ['sums', 'counts']) {
      const part = list.filter((a) => a.affix === s);
      if (part.length) body.append(h('h4', {}, t(`af_${s}`), h('span', { class: 'dim' }, ` ${part.length}`)), ...part.map((a) => pseudoRow(a, inTarget)));
    }
    for (const [affix, kind] of SECTIONS) {
      const part = list.filter((a) => a.affix === affix && a.kind === kind);
      if (!part.length) continue;
      const title = t(affix === 'prefix' ? 'afPrefixes' : 'afSuffixes') + (kind === 'n' ? '' : `: ${t(kind === 'd' ? 'afDesecrated' : 'afSpecial')}`);
      body.append(h('h4', {}, title, h('span', { class: 'dim' }, ` ${part.length}`)), ...part.map((a) => affixRow(a, inTarget)));
    }
    if (!list.length) body.append(h('div', { class: 'empty' }, t('afNothing')));
    body.scrollTop = scroll;
  }

  // numbers typed on the site don't change its markup
  let timer = null;
  document.addEventListener('input', (e) => {
    if (!e.target.matches?.('input.minmax') || !root.isConnected || root.hidden) return;
    clearTimeout(timer); timer = setTimeout(render, 200);
  }, true);

  const showItem = (item) => {
    if (busy) return;
    closeSuggest();
    itemView.show(item, true); mode = 'item'; lastSig = null; render(); body.scrollTop = 0;
  };

  return { root, render, showItem, focus: () => (find.hidden ? baseInput : find).focus() };
}
