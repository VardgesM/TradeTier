/* Sets: one group of affixes saved under a name, to put into any other search. */
import { t } from '../i18n.mjs';
import * as Pool from './pool.mjs';
import * as Site from './site.mjs';
import { newId } from '../bookmarks/model.mjs';

const range = (min, max) => [min && `≥ ${min}`, max && `≤ ${max}`].filter(Boolean).join(' ');

export function createSetsView({ h, toast, run, langs, choose, target, context, sets }) {
  function read(group) {
    const kind = group.all ? 'and' : Object.keys(Site.GROUPS).find((k) => Site.GROUPS[k].includes(group.name));
    if (!kind) return null;
    const filters = Site.selected().filter((f) => f.group === group.el && !f.off).map((f) => {
      const a = f.ids.size ? Pool.filterFor(f.letter, Pool.bestId(f.ids, context().indexes)) : { letter: f.letter, id: null, en: f.text, ru: f.text, pos: { en: 0, ru: 0 } };
      return { ...a, min: f.min, max: f.max, weight: f.weight, tier: f.tier };
    });
    return { kind, min: group.min, max: group.max, filters };
  }

  async function save(name) {
    const group = target(), set = group && read(group);
    if (!set?.filters.length) return toast(t('stNothing'));
    set.name = name.trim() || set.filters.slice(0, 2).map((f) => f[langs()[0]]).join(', ');
    await sets.change((d) => { d.sets.push({ id: newId(), ...set }); });
    toast(t('stSaved', { name: set.name }));
  }

  const insert = (set) => run(async () => {
    const now = target();
    const el = set.kind === 'and' && now?.all ? now.el : await Site.addGroup(set.kind);
    if (!el) return false;
    if (set.kind !== 'and') Site.setGroupNumbers(el, { min: set.min, max: set.max });
    const missed = [];
    for (const f of set.filters) {
      if (!await Site.addStat(f, langs(), null, false, el)) { missed.push(f[langs()[0]]); continue; }
      const row = Site.selected().filter((x) => x.group === el && Site.isFor(x, f)).pop()?.row;
      if (row) Site.setNumbers(row, f);
    }
    choose(el);
    toast([t('itDone', { n: set.filters.length - missed.length, m: set.filters.length }), missed.length && t('itMissed', { list: missed.join('; ') })].filter(Boolean).join(' '));
    return true;
  });

  const remove = async (set) => {
    await sets.change((d) => { d.sets = d.sets.filter((s) => s.id !== set.id); });
    toast(t('stDeleted', { name: set.name }), () => sets.change((d) => { d.sets.push(set); }));
  };

  function render() {
    const list = sets.list(), name = h('input', { type: 'text', class: 'field', placeholder: t('stName'), 'aria-label': t('stName'), onkeydown: (e) => { if (e.key === 'Enter') save(name.value); } });
    return [
      h('h4', {}, t('stOpen'), h('span', { class: 'dim' }, ` ${list.length}`)),
      ...list.map((s) => h('div', { class: 'set' },
        h('button', { type: 'button', class: 'main', title: `${t('stInsert')}\n${s.filters.map((f) => `${f[langs()[0]]} ${range(f.min, f.max)}`).join('\n')}`, onclick: () => insert(s) },
          s.name, h('small', {}, `${t(`group_${s.kind}`)} ${range(s.min, s.max)} · ${t('stCount', { n: s.filters.length })}`)),
        h('button', { type: 'button', class: 'rm', title: t('stDelete'), 'aria-label': `${t('stDelete')}: ${s.name}`, onclick: () => remove(s) }, '×'))),
      !list.length ? h('div', { class: 'empty' }, t('stEmpty')) : '',
      h('div', { class: 'box' }, h('div', { class: 'save-set' }, name, h('button', { type: 'button', class: 'go', onclick: () => save(name.value) }, t('stSave')))),
    ];
  }
  return { render };
}
