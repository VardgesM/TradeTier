/* "Affixes" tab: what the chosen base can roll. Clicking an affix or tier adds it to the search. */
import { t, getLang, typeName } from '../i18n.mjs';
import { norm, detectTypes, pickedItem } from '../content/detect.mjs';
import { computeAllTiers, computeThresholds, isSingleRange } from '../tiers/compute.mjs';
import * as Pool from './pool.mjs';
import * as Site from './site.mjs';

const num = (v) => String(Math.round(v * 100) / 100);
const span = (ranges) => ranges.map(([a, b]) => (a === b ? num(a) : `${num(a)}–${num(b)}`)).join(' / ');
const SECTIONS = [['prefix', 'n'], ['suffix', 'n'], ['prefix', 'd'], ['suffix', 'd'], ['prefix', 's'], ['suffix', 's']];

export function createPoolView({ h, toast }) {
  let variant = null;   // profile picked with the chips, for a class whose bases differ
  let query = '', openRow = null, busy = false, lastSig = null;

  const baseInput = h('input', { type: 'text', class: 'field', autocomplete: 'off', role: 'combobox', 'aria-expanded': 'false' });
  const baseList = h('div', { class: 'suggest', hidden: true });
  const chips = h('div', { class: 'chips' });
  const find = h('input', { type: 'search', class: 'field' });
  const body = h('div', { class: 'list affixes' });
  const root = h('div', { class: 'pool' }, h('div', { class: 'pool-top' }, h('div', { class: 'combo' }, baseInput, baseList), chips, find), body);

  // What the page searches for: an exact base, or a class.
  function context() {
    const item = pickedItem(), base = Pool.profileOfBase(item);
    if (base) return { item, unique: base.unique, cls: Pool.profile(base.index).cls, indexes: [base.index] };
    const types = [...(detectTypes() || [])];
    if (types.length !== 1) return { item, cls: null, none: !!item || (!!detectTypes() && !types.length) };
    const all = Pool.profilesOf(types[0]);
    if (!all.length) return { item, cls: null, none: true };
    const narrow = all.find((p) => p.i === variant);
    return { item: '', cls: types[0], all, indexes: narrow ? [narrow.i] : all.map((p) => p.i) };
  }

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
      ...hits.map((b) => option(b[lang], typeName(Pool.profile(b[2]).cls), () => run(() => Site.setBase(b[lang])))));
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
  function add(a, family, value) {
    const lang = getLang();
    run(() => Site.addStat({ text: a[lang], kind: a.kind, pos: a.pos[lang], value, inverted: family.inverted }));
  }

  function affixRow(a, present) {
    const f = Pool.familyOfLadder(a.index), single = isSingleRange(f), isOpen = openRow === a.index;
    const on = present.has(Site.filterKey(a.kind, a[getLang()]));
    const head = h('div', { class: `affix${on ? ' on' : ''}` },
      h('button', { type: 'button', class: 'main', title: t('afAdd'), onclick: () => add(a, f, null) },
        h('span', { class: 'plus' }, on ? '✓' : '+'),
        h('span', { class: 'x' }, a[getLang()], a.hybrid && h('small', {}, ` ${t('afHybrid')}`))),
      h('button', {
        type: 'button', class: 'tiers', 'aria-expanded': String(isOpen), title: t('afTiers'),
        onclick: () => { openRow = isOpen ? null : a.index; lastSig = null; render(); },
      }, single ? span(f.tiers[0].ranges) : `${t('T')}1–${f.tiers.length} ${isOpen ? '▴' : '▾'}`));
    if (!isOpen) return head;
    const rows = single
      ? computeThresholds(f).reverse().map((o) => [o.pct === 0 ? t('worst') : o.pct === 1 ? t('best') : o.label, o.min, '', ''])
      : computeAllTiers(f).map((o) => [`${t('T')}${o.tier}`, f.inverted ? o.max : o.min, span(o.ranges), o.ilvl ? t('afLevel', { n: o.ilvl }) : '']);
    return h('div', {}, head, h('div', { class: 'ladder' }, ...rows.map(([name, value, range, lvl]) =>
      h('button', { type: 'button', onclick: () => add(a, f, value) },
        h('b', {}, name), h('span', {}, `${f.inverted ? '≤' : '≥'} ${num(value)}`), h('span', { class: 'dim' }, range), h('span', { class: 'dim lvl' }, lvl)))));
  }

  function render() {
    if (busy) return;
    const ctx = context(), present = Site.presentKeys();
    const sig = JSON.stringify([getLang(), ctx.item, ctx.cls, ctx.indexes, ctx.none, query, openRow, [...present]]);
    if (sig === lastSig) return; // nothing changed: keep focus and scroll
    lastSig = sig;
    baseInput.placeholder = t('afBase'); baseInput.setAttribute('aria-label', t('afBase'));
    find.placeholder = t('afFind'); find.setAttribute('aria-label', t('afFind'));
    if (baseList.hidden) baseInput.value = ctx.item || (ctx.cls ? typeName(ctx.cls) : '');
    find.hidden = !ctx.cls;

    // Bases of a class differ by defence type (armour) or are single items (jewels)
    const narrow = (ctx.all || []).filter((p) => p.variant || p.cls === 'jewel');
    chips.hidden = narrow.length < 2;
    chips.replaceChildren(...(chips.hidden ? [] : [null, ...narrow]).map((p) => h('button', {
      type: 'button', 'aria-pressed': String(p ? p.i === variant : !narrow.some((x) => x.i === variant)),
      onclick: () => { variant = p?.i ?? null; lastSig = null; render(); },
    }, p ? p.name[li()] : t('afAll'))));

    if (!ctx.cls) {
      body.replaceChildren(h('div', { class: 'empty' }, t(ctx.none ? 'afUnknown' : 'afPick')));
      return;
    }
    const scroll = body.scrollTop;
    const list = Pool.affixesOf(ctx.indexes).filter((a) => !query.trim() || Pool.matches(a[getLang()], query))
      .sort((a, b) => a[getLang()].localeCompare(b[getLang()]));
    body.replaceChildren(ctx.unique ? h('div', { class: 'empty' }, t('afUnique')) : '');
    for (const [affix, kind] of SECTIONS) {
      const part = list.filter((a) => a.affix === affix && a.kind === kind);
      if (!part.length) continue;
      const title = t(affix === 'prefix' ? 'afPrefixes' : 'afSuffixes') + (kind === 'n' ? '' : `: ${t(kind === 'd' ? 'afDesecrated' : 'afSpecial')}`);
      body.append(h('h4', {}, title, h('span', { class: 'dim' }, ` ${part.length}`)), ...part.map((a) => affixRow(a, present)));
    }
    if (!list.length) body.append(h('div', { class: 'empty' }, t('afNothing')));
    body.scrollTop = scroll;
  }

  return { root, render, focus: () => (find.hidden ? baseInput : find).focus() };
}
