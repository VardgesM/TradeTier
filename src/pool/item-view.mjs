/* "Item from the game": a pasted item becomes a search. The user picks which mods matter. */
import { t, getLang, typeName } from '../i18n.mjs';
import { detectTypes } from '../content/detect.mjs';
import * as Site from './site.mjs';
import { parseItem, isWanted, enough } from './item.mjs';
import { readItem } from './picture.mjs';
import { readPicture } from '../ocr/client.mjs';

export function createItemView({ h, toast, run, langs, choose, target, redraw, close }) {
  let item = null, scope = 'base', by = 'tier', need = 'all', some = 1, clear = true, box = null, busy = false, turn = 0, missed = null; // missed: lines of a picture we couldn't match

  function load(text) {
    const next = parseItem(text);
    if (next) show(next);
    return !!next;
  }

  // `loose`: the item comes from a search result
  function show(next, loose = false) {
    item = next; missed = null;
    busy = false; turn++; // a picture still being read is no longer wanted
    scope = item.unique ? 'item' : item.base ? 'base' : 'keep';
    need = 'all';
    for (const m of item.mods) { m.on = isWanted(item, m); m.own = null; }
    const count = item.mods.filter((m) => m.on).length;
    some = loose ? enough(count) : Math.max(1, count - 1);
    if (loose && some < count) need = 'some';
  }

  async function loadPicture(blob) {
    const mine = ++turn; // the newest picture wins
    busy = true; item = null; redraw();
    try {
      const best = await readItem((lang) => readPicture(blob, lang), getLang() === 'ru' ? ['ru', 'en'] : ['en', 'ru']);
      if (mine !== turn) return;
      if (best && load(best.text)) { missed = best.missed; toast(t('pcDone', { n: item.mods.length })); } else toast(t('pcNone'));
    } catch (e) {
      if (mine !== turn) return;
      console.error('[TradeTier] picture:', e);
      toast(t('pcFail'));
    }
    busy = false; redraw();
  }

  const valueOf = (m) => m.own ?? (by === 'tier' ? m.floor : m.value) ?? '';

  // Mods outside our data are looked up on the site by their wording.
  const affixOf = (m) => {
    if (m.filter) return m.filter;
    const text = m.text.replace(/[+-]?\d+(?:\.\d+)?(?:\([^)]*\))?/g, '#');
    return { id: null, letter: m.letter, en: text, ru: text, pos: { en: 0, ru: 0 } };
  };

  const apply = () => run(async () => {
    const mods = item.mods.filter((m) => m.on);
    if (clear && !await Site.clearStats()) return false;
    if (scope !== 'keep' && item.base) {
      // the category may hold another class from the previous search
      if (!await Site.clearItem()) return false;
      const now = [...(detectTypes() || [])];
      if (!(now.length === 1 && now[0] === item.base.cls) && !await Site.setCategory(item.base.cls)) return false;
      const [en, ru] = item.base.names, base = getLang() === 'ru' ? [ru, en] : [en, ru];
      if (scope !== 'class' && !await Site.setBase(scope === 'item' ? [item.name, ...base] : base)) return false;
    }
    let into = clear ? null : target()?.el;
    if (need === 'some' && mods.length) {
      into = await Site.addGroup('count');
      if (!into) return false;
      Site.setGroupNumbers(into, { min: Math.min(some, mods.length) });
    }
    const missed = [];
    for (const m of mods) {
      const a = affixOf(m), v = valueOf(m);
      if (!await Site.addStat(a, a.id == null ? langs().slice(0, 1) : langs(), v === '' ? null : v, m.inverted, into)) missed.push(m.text);
    }
    if (into) choose(into);
    close();
    toast([mods.length ? t('itDone', { n: mods.length - missed.length, m: mods.length }) : t('itReady'), missed.length && t('itMissed', { list: missed.join('; ') })].filter(Boolean).join(' '));
    return true;
  });

  const options = (label, list, now, set, ...more) => h('div', { class: 'opt' }, h('span', {}, label), h('div', { class: 'chips' },
    ...list.filter(Boolean).map(([key, text]) => h('button', { type: 'button', 'aria-pressed': String(key === now), onclick: () => { set(key); redraw(); } }, text)), ...more));

  function modRow(m) {
    const kind = m.letter === 'e' ? null : h('small', {}, ` ${t(`kind_${m.letter}`).toLowerCase()}`);
    return h('label', { class: `itmod${m.filter ? '' : ' no'}${missed && m.odd ? ' odd' : ''}`, title: !m.filter ? t('itNoFilter') : missed && m.odd ? t('pcOdd') : m.text },
      h('input', { type: 'checkbox', checked: m.on, onchange: (e) => { m.on = e.target.checked; redraw(); } }),
      h('b', {}, m.tiers.map((n) => t('T') + n).join('+')),
      h('span', { class: 'x' }, m.filter ? m.filter[getLang()] : m.text, kind),
      m.value == null ? '' : h('input', { type: 'number', step: 'any', class: 'field', value: String(valueOf(m)), 'aria-label': m.text,
        onchange: (e) => { m.own = e.target.value; } }));
  }

  function render() {
    if (!item) {
      box = h('textarea', { class: 'field paste', placeholder: t('itHint'), 'aria-label': t('itOpen') });
      const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: (e) => { if (e.target.files[0]) loadPicture(e.target.files[0]); } });
      return [h('div', { class: 'box' }, busy ? h('div', { class: 'empty', role: 'status' }, t('pcBusy')) : box,
        h('button', { type: 'button', class: 'pic', disabled: busy, onclick: () => file.click() }, t('pcOpen')), file,
        h('div', { class: 'dim' }, t('pcHint')))];
    }
    const b = item.base, count = item.mods.filter((m) => m.on).length;
    return [
      h('h4', { class: 'with-btn' }, h('span', {}, item.name),
        h('button', { type: 'button', class: 'shift', onclick: () => { item = null; redraw(); box.focus(); } }, t('itOther'))),
      missed && h('div', { class: 'note' }, t('pcCheck'), ...missed.map((l) => h('div', { class: 'dim' }, t('pcMissed', { text: l })))),
      ...item.mods.map(modRow),
      h('div', { class: 'box' },
        b && options(t('itFor'), [item.unique && ['item', t('itThis')], ['base', t('itBase')], ['class', t('itClass', { name: typeName(b.cls) })], ['keep', t('itKeep')]], scope, (k) => { scope = k; }),
        options(t('itNumbers'), [['tier', t('itByTier')], ['value', t('itByValue')]], by, (k) => { by = k; item.mods.forEach((m) => { m.own = null; }); }),
        options(t('itNeed'), [['all', t('itAll')], ['some', t('itSome')]], need, (k) => { need = k; },
          h('input', { type: 'number', min: 1, max: count || 1, class: 'field n', value: String(Math.min(some, count || 1)), 'aria-label': t('itSome'),
            onchange: (e) => { some = Math.max(1, Number(e.target.value) || 1); need = 'some'; redraw(); } }), h('span', { class: 'dim' }, `/ ${count}`)),
        h('label', {}, h('input', { type: 'checkbox', checked: clear, onchange: (e) => { clear = e.target.checked; } }), t('itClear')),
        h('button', { type: 'button', class: 'go', disabled: !count && scope === 'keep', onclick: apply }, t('itGo'))),
    ].filter(Boolean);
  }
  return { load, show, loadPicture, render, focus: () => box?.isConnected && box.focus() };
}
