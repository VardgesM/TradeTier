/*
 * Entry point: finds stat-filter rows and puts a tier control left of their MIN box.
 * Everything keys on language-independent markup (class names); row titles are looked
 * up in an index holding the English and Russian text of every mod.
 */
import { computeAllTiers, computeThresholds } from '../tiers/compute.mjs';
import { resolveFamily, setItemData, detectTypes, pickedItem, norm } from './detect.mjs';
import { isAffixSplit, buildCombinedFamily } from './affix.mjs';
import { createTierControl } from '../ui/tier-control.mjs';
import { setSelection, clearSelection, retainOnly } from './store.mjs';
import { initResults } from './results.mjs';
import { detectLang, setLang } from '../i18n.mjs';
import { buildIndex } from './stat-index.mjs';
import { readTitle } from './rows.mjs';
import { setPool, profileOfBase, familyOn } from '../pool/pool.mjs';
import { initPanel, findSimilar, tick } from '../bookmarks/panel.mjs';

const RT = (typeof browser !== 'undefined' ? browser : chrome).runtime;
// Desecrated and fractured mods use the explicit ladder of the same stat.
const TIERED = new Set(['explicit', 'desecrated', 'fractured']);

let INDEX = null;
let loading = null;
let idCounter = 0;
const rowState = new WeakMap(); // row → { families, combined, family, ambiguous, update }

const onTradePage = () =>
  /^\/trade2(\/|$)/.test(location.pathname) || /^\/([a-z]{2}\/)?trade(\/|$)/.test(location.pathname);

function resolve(st, { types, base }) {
  if (base) return { family: familyOn(base.index, st.ids, st.type === 'desecrated'), ambiguous: false };
  const { family, ambiguous } = resolveFamily(st.families, types);
  if (!st.combined) return { family, ambiguous };
  // Rolls as prefix and suffix: one ladder when the item type allows only one of them
  return { family: ambiguous ? st.combined : family, ambiguous: false };
}

function processRow(row, ctx) {
  const titleEl = row.querySelector('.filter-title');
  if (!titleEl) return; // being edited
  const { type, text } = readTitle(titleEl);
  const key = `${type || ''}::${norm(text)}`;

  if (row.dataset.poe2tfTpl === key) {
    const st = rowState.get(row);
    if (!st) return;
    const r = resolve(st, ctx); // the item type may have changed since
    if (r.family !== st.family || r.ambiguous !== st.ambiguous) {
      Object.assign(st, r);
      st.update(r.family, r.ambiguous);
      if (!r.family) clearSelection(row.dataset.poe2tfId);
    }
    return;
  }

  row.querySelector('.poe2tf-control')?.remove();
  if (row.dataset.poe2tfId) clearSelection(row.dataset.poe2tfId);
  rowState.delete(row);
  row.dataset.poe2tfTpl = key;

  if (type && !TIERED.has(type)) return;
  const hit = INDEX.get(norm(text));
  const [minInput, maxInput = null] = row.querySelectorAll('input.minmax');
  if (!hit || !minInput) return;

  const id = row.dataset.poe2tfId || (row.dataset.poe2tfId = String(++idCounter));
  const st = { type, ids: hit.ids, families: hit.families, combined: isAffixSplit(hit.families) ? buildCombinedFamily(hit.families) : null };
  Object.assign(st, resolve(st, ctx));
  const control = createTierControl({
    title: text,
    families: st.combined ? [st.combined] : st.families,
    affixSplit: !!st.combined,
    family: st.family, ambiguous: st.ambiguous, minInput, maxInput, computeAllTiers, computeThresholds,
    onChange: (entry, pick) => setSelection(id, { entry, ids: hit.ids, templates: hit.templates, ...pick }),
    onClear: () => clearSelection(id),
  });
  st.update = control.update;
  rowState.set(row, st);
  minInput.parentNode.insertBefore(control.root, minInput);
}

let panelReady = null;
async function scan() {
  if (!onTradePage()) { tick(); return; }
  if (!INDEX) {
    loading ??= Promise.all(['tiers', 'pool', 'filters'].map((n) => fetch(RT.getURL(`assets/${n}.json`)).then((r) => r.json()))).then(([data, pool, rest]) => {
      setPool(pool, rest);
      setItemData(data);
      INDEX = buildIndex(data.stats);
      initResults((item) => findSimilar(item).catch((e) => console.error('[TradeTier] similar:', e)));
    });
    await loading;
  }
  setLang(detectLang(location.hostname, location.pathname, document.documentElement.lang,
    document.querySelector('.filter-select-mutate input')?.placeholder));

  panelReady ??= initPanel().catch((e) => console.error('[TradeTier] bookmarks:', e));
  const ctx = { types: detectTypes(), base: profileOfBase(pickedItem()) };
  const live = new Set();
  for (const row of document.querySelectorAll('.filter.full-span')) {
    if (!row.querySelector('input.minmax')) continue;
    processRow(row, ctx);
    if (rowState.has(row)) live.add(row.dataset.poe2tfId);
  }
  retainOnly(live);
  await panelReady;
  tick();
}

const safeScan = () => scan().catch((e) => { loading = null; console.error('[TradeTier]', e); });
let timer = null;
new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(safeScan, 150); })
  .observe(document.documentElement, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'placeholder', 'value'],
  });
safeScan();
