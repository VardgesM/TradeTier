/*
 * Bookmark and history drawer on the left edge. Lives in a shadow root so the site's styles
 * and ours don't touch. Hovering (or focusing) an entry shows the saved filters.
 */
import { t } from '../i18n.mjs';
import * as M from './model.mjs';
import * as store from './storage.mjs';
import { readSearchName, readSnapshot } from './capture.mjs';
import { createPoolView } from '../pool/view.mjs';
import { similarQuery } from '../pool/result-item.mjs';
import { decodeState, encodeState, gist } from './state.mjs';

const RT = (typeof browser !== 'undefined' ? browser : chrome).runtime;
let host = null, root = null, panel = null, tabBtn = null, list = null, bar = null, toastEl = null;
let ui = { open: false, tab: 'bookmarks' };
let data = M.emptyStore();
let tip = null, menu = null, menuOwner = null, editing = null, dragId = null, toastTimer = null;
let pool = null;
let lastFirst = null, lastHref = null;

function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.filter((k) => k != null && k !== false));
  return e;
}

const here = () => M.parseUrl(location.href);
const currentLeague = () => here()?.league || null;

function capture() {
  const loc = here();
  if (!loc?.state || !loc.league) return null;
  const { live, ...rest } = loc;
  return { ...rest, live: false, snap: readSnapshot() };
}

// ── actions ───────────────────────────────────────────────────────────────
async function saveCurrent(folderId = null, typedName = readSearchName()) {
  const cur = capture();
  if (!cur) return toast(t('bmNothing'));
  const dup = [...M.walk(data.tree)].find((n) => n.kind === 'link' && M.sameSearch(n, cur));
  if (dup) return toast(t('bmExists', { name: dup.name }));
  const node = { id: M.newId(), kind: 'link', name: M.autoName(typedName, cur.snap, t('bmUntitled')), pinned: false, done: false, ...cur };
  await setUi({ open: true, tab: 'bookmarks' });
  // A name from the search bar is final; an invented one is offered for editing.
  if (!typedName) editing = node.id;
  await change((d) => { M.insert(d.tree, node, folderId, 'into'); });
  if (typedName) toast(t('bmSaved', { name: node.name }));
}

async function change(fn) {
  const r = await store.update(fn);
  data = await store.load();
  render();
  return r;
}
const patch = (id, props) => change((d) => { const n = M.find(d.tree, id); if (n) Object.assign(n, props); });

async function del(node) {
  const before = structuredClone(data.tree);
  await change((d) => { M.remove(d.tree, node.id); });
  toast(t('bmDeleted', { name: node.name }), () => change((d) => {
    // put it back only; other changes made meanwhile stay
    if (M.find(d.tree, node.id)) return;
    const siblings = (function f(l) { if (l.some((n) => n.id === node.id)) return l; for (const n of l) if (n.children) { const r = f(n.children); if (r) return r; } return null; })(before);
    const i = siblings.findIndex((n) => n.id === node.id);
    const prev = siblings.slice(0, i).reverse().find((n) => M.find(d.tree, n.id));
    const next = siblings.slice(i + 1).find((n) => M.find(d.tree, n.id));
    const parent = [...M.walk(before)].find((n) => n.children === siblings);
    if (prev) M.insert(d.tree, node, prev.id, 'after');
    else if (next) M.insert(d.tree, node, next.id, 'before');
    else M.insert(d.tree, node, parent?.id, 'into');
  }));
}

function exportFile() {
  const url = URL.createObjectURL(new Blob([M.exportText(data.tree, data.sets)], { type: 'application/json' }));
  h('a', { href: url, download: 'tradetier-bookmarks.json' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function importFile() {
  const input = h('input', { type: 'file', accept: '.json,application/json' });
  input.addEventListener('change', async () => {
    try {
      const text = await input.files[0].text(), nodes = M.parseImport(text), sets = M.parseSets(text);
      await change((d) => { d.tree.push(...nodes); d.sets.push(...sets); });
      toast(t('bmImported', { n: [...M.walk(nodes)].filter((n) => n.kind === 'link').length }));
    } catch { toast(t('bmBadFile')); }
  });
  input.click();
}

function toast(text, undo) {
  if (!ui.open) setUi({ open: true });
  clearTimeout(toastTimer);
  toastEl.replaceChildren(h('span', {}, text));
  if (undo) toastEl.append(h('button', { type: 'button', onclick: () => { toastEl.hidden = true; undo(); } }, t('bmUndo')));
  toastEl.hidden = false;
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, undo ? 8000 : 4000);
}

// ── hover overlay ─────────────────────────────────────────────────────────
function hideTip() { tip?.remove(); tip = null; }
function showTip(entry, row) {
  hideTip();
  if (menu || dragId) return;
  const { props, groups } = entry.snap || { props: [], groups: [] };
  const league = (!entry.pinned && ui.tab === 'bookmarks' && currentLeague()) || entry.league;
  tip = h('div', { class: 'tip', role: 'tooltip' }, h('h3', {}, entry.name), h('div', { class: 'league' }, league));
  if (props.length) {
    const dl = h('dl');
    for (const p of props) dl.append(h('dt', {}, p.label), h('dd', {}, p.value));
    tip.append(dl);
  }
  for (const g of groups) {
    tip.append(h('h4', {}, g.title || t('bmStats')));
    for (const f of g.filters) {
      tip.append(h('div', { class: `mod${f.off ? ' off' : ''}` },
        h('span', { class: 't' }, f.tier),
        h('span', { class: 'x' }, f.text, f.type && !/^(explicit|свойство предмета)$/i.test(f.type) ? h('small', {}, ` (${f.type})`) : null),
        h('span', { class: 'v' }, [f.extra, M.formatRange(f.min, f.max)].filter(Boolean).join(' '))));
    }
  }
  if (!props.length && !groups.length) tip.append(h('div', { class: 'none' }, t('bmNoFilters')));
  root.append(tip);
  const r = row.getBoundingClientRect();
  tip.style.left = `${panel.getBoundingClientRect().right + 8}px`;
  tip.style.top = `${Math.max(8, Math.min(r.top - 6, innerHeight - tip.offsetHeight - 8))}px`;
}

// ── menus ─────────────────────────────────────────────────────────────────
function closeMenu(refocus) {
  if (!menu) return;
  menu.remove(); menu = null;
  if (refocus) menuOwner?.focus();
}
function openMenu(btn, items, extra) {
  const again = menu && menuOwner === btn;
  closeMenu(); hideTip();
  if (again) return;
  menuOwner = btn;
  menu = h('div', { class: 'menu' }, extra);
  for (const [label, fn, cls] of items.filter(Boolean)) {
    menu.append(h('button', { type: 'button', class: cls, onclick: () => { closeMenu(); fn(); } }, label));
  }
  root.append(menu);
  const r = btn.getBoundingClientRect();
  menu.style.left = `${Math.max(6, r.right - menu.offsetWidth)}px`;
  menu.style.top = `${r.bottom + menu.offsetHeight + 4 > innerHeight ? Math.max(6, r.top - menu.offsetHeight - 2) : r.bottom + 2}px`;
  menu.querySelector('button')?.focus({ focusVisible: false });
}
const rename = (id) => { editing = id; render(); };

function linkMenu(btn, n) {
  openMenu(btn, [
    [t('bmNewTab'), () => window.open(M.buildUrl(n, currentLeague()), '_blank', 'noopener')],
    [t('bmLive'), () => location.assign(M.buildUrl(n, currentLeague(), true))],
    [t('bmRename'), () => rename(n.id)],
    [t('bmReplace'), () => {
      const cur = capture();
      if (!cur) return toast(t('bmNothing'));
      const { live, ...rest } = cur;
      return patch(n.id, rest).then(() => toast(t('bmReplaced', { name: n.name })));
    }],
    [t(n.done ? 'bmUndone' : 'bmDone'), () => patch(n.id, { done: !n.done })],
    [n.pinned ? t('bmUnpin') : t('bmPin', { league: n.league }), () => patch(n.id, { pinned: !n.pinned })],
    [t('bmDelete'), () => del(n), 'danger'],
  ]);
}
function folderMenu(btn, n) {
  const icons = h('div', { class: 'icons' }, ...M.ICONS.map((i) =>
    h('button', { type: 'button', onclick: () => { closeMenu(); patch(n.id, { icon: i }); } }, i)));
  openMenu(btn, [
    [t('bmRename'), () => rename(n.id)],
    [t('bmSubfolder'), () => addFolder(n.id)],
    [t('bmDelete'), () => del(n), 'danger'],
  ], icons);
}
function addFolder(parentId = null) {
  const node = { id: M.newId(), kind: 'folder', name: t('bmNewFolder'), icon: M.ICONS[0], open: true, children: [] };
  editing = node.id;
  return change((d) => { M.insert(d.tree, node, parentId, 'into'); });
}

// ── rows ──────────────────────────────────────────────────────────────────
function editor(n) {
  let finished = false;
  const finish = (save) => {
    if (finished) return;
    finished = true; editing = null;
    const name = input.value.replace(/\s+/g, ' ').trim();
    if (save && name && name !== n.name) patch(n.id, { name }); else render();
  };
  const input = h('input', {
    type: 'text', value: n.name, maxlength: 200, 'aria-label': t('bmRename'), onblur: () => finish(true),
    onkeydown: (e) => { if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') { e.stopPropagation(); finish(false); } },
  });
  setTimeout(() => { input.focus(); input.select(); });
  return input;
}

function dropZone(e, row, n) {
  const r = row.getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
  if (n.kind === 'folder' && y > 0.25 && (y < 0.75 || n.open)) return 'into';
  return y < 0.5 ? 'before' : 'after';
}
const clearDrop = () => root.querySelectorAll('.before,.after,.into').forEach((x) => x.classList.remove('before', 'after', 'into'));
function draggable(row, n) {
  row.draggable = editing !== n.id;
  row.addEventListener('dragstart', (e) => {
    e.stopPropagation(); hideTip(); closeMenu(); dragId = n.id;
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', n.name);
    row.classList.add('dragging');
  });
  row.addEventListener('dragend', () => { dragId = null; clearDrop(); row.classList.remove('dragging'); });
  row.addEventListener('dragover', (e) => {
    if (!dragId || dragId === n.id) return;
    e.preventDefault(); e.stopPropagation(); clearDrop(); row.classList.add(dropZone(e, row, n));
  });
  row.addEventListener('drop', (e) => {
    if (!dragId) return;
    e.preventDefault(); e.stopPropagation();
    const id = dragId, where = dropZone(e, row, n);
    dragId = null; clearDrop();
    change((d) => { M.move(d.tree, id, n.id, where); });
  });
}

function entryRow(entry, href, extra, active) {
  const link = h('a', { class: 'main', href, draggable: 'false' }, h('span', { class: 'name' }, entry.name), ...extra);
  const row = h('div', { class: `row${active ? ' active' : ''}${entry.done ? ' done' : ''}` }, link);
  row.addEventListener('mouseenter', () => showTip(entry, row));
  row.addEventListener('mouseleave', hideTip);
  link.addEventListener('focus', () => { if (link.matches(':focus-visible')) showTip(entry, row); });
  link.addEventListener('blur', hideTip);
  return row;
}

function renderNode(n, loc) {
  if (editing === n.id) return h('div', { class: 'row' }, editor(n));
  if (n.kind === 'link') {
    const row = entryRow(n, M.buildUrl(n, loc?.league), [n.pinned && h('span', { class: 'chip' }, `📌 ${n.league}`)], M.sameSearch(n, loc));
    row.append(h('button', { type: 'button', class: 'act', 'aria-label': t('bmMenu'), onclick: (e) => linkMenu(e.currentTarget, n) }, '⋯'));
    draggable(row, n);
    return row;
  }
  const row = h('div', { class: 'row folder' },
    h('button', { type: 'button', class: 'main', 'aria-expanded': String(n.open), onclick: () => patch(n.id, { open: !n.open }) },
      h('span', {}, n.icon), h('span', { class: 'name' }, n.name),
      h('span', { class: 'count' }, String([...M.walk(n.children)].filter((c) => c.kind === 'link').length))),
    h('button', { type: 'button', class: 'act', title: t('bmSaveHere'), 'aria-label': t('bmSaveHere'), ...saveHandlers(n.id) }, '＋'),
    h('button', { type: 'button', class: 'act', 'aria-label': t('bmMenu'), onclick: (e) => folderMenu(e.currentTarget, n) }, '⋯'));
  draggable(row, n);
  if (!n.open) return row;
  const kids = h('div', { class: 'kids' }, ...n.children.map((c) => renderNode(c, loc)));
  if (!n.children.length) kids.append(h('div', { class: 'empty' }, t('bmEmptyFolder')));
  return h('div', {}, row, kids);
}

// Clicking our button blurs the search box, and the site then drops typed text that wasn't
// picked from the list, so the name is read on pointerdown.
function saveHandlers(folderId) {
  let typed = null;
  return {
    onpointerdown: () => { typed = readSearchName(); },
    onclick: () => { const name = typed ?? readSearchName(); typed = null; saveCurrent(folderId, name); },
  };
}

function ago(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  return m < 1 ? t('bmNow') : m < 60 ? t('bmMin', { n: m }) : m < 1440 ? t('bmHour', { n: Math.round(m / 60) }) : t('bmDay', { n: Math.round(m / 1440) });
}

function render() {
  if (!panel) return;
  hideTip(); closeMenu();
  const visible = !!here();
  panel.hidden = !visible || !ui.open;
  tabBtn.hidden = !visible || ui.open;
  if (panel.hidden) return;
  for (const b of panel.querySelectorAll('[role=tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === ui.tab));
  const loc = here(), scroll = list.scrollTop, isBm = ui.tab === 'bookmarks', isPool = ui.tab === 'affixes';
  bar.hidden = !isBm;
  list.hidden = isPool; pool.root.hidden = !isPool;
  panel.classList.toggle('wide', isPool);
  if (isPool) { pool.render(); return; }
  if (isBm) {
    list.replaceChildren(...data.tree.map((n) => renderNode(n, loc)));
    if (!data.tree.length) list.append(h('div', { class: 'empty' }, t('bmEmpty')));
  } else {
    list.replaceChildren(...data.history.map((e) => {
      const row = entryRow({ ...e, pinned: true }, M.buildUrl({ ...e, pinned: true }), [h('span', { class: 'when' }, ago(e.at))], M.sameSearch(e, loc));
      row.append(h('button', {
        type: 'button', class: 'act', title: t('bmToBookmarks'), 'aria-label': t('bmToBookmarks'),
        onclick: () => {
          const { at, ...rest } = e;
          change((d) => { M.insert(d.tree, { id: M.newId(), kind: 'link', pinned: false, done: false, ...rest }); }).then(() => toast(t('bmSaved', { name: e.name })));
        },
      }, '＋'));
      return row;
    }));
    if (!data.history.length) list.append(h('div', { class: 'empty' }, t('bmNoHistory')));
    else list.append(h('button', { type: 'button', class: 'empty', onclick: () => {
      const old = data.history;
      change((d) => { d.history = []; }).then(() => toast(t('bmCleared'), () => change((d) => { d.history = [...d.history, ...old].slice(0, M.HISTORY_MAX); })));
    } }, t('bmClear')));
  }
  list.scrollTop = scroll;
}

async function setUi(p) {
  ui = { ...ui, ...p };
  render();
  await store.saveUi(ui);
}

// ── hotkeys: physical keys, so they work in the Russian layout ────────────
function focusEl(sel) {
  const e = [...document.querySelectorAll(sel)].pop();
  if (!e) return;
  e.scrollIntoView({ block: 'center' });
  e.focus();
}
const HOTKEYS = {
  KeyB: () => setUi({ open: !ui.open }),
  KeyS: () => saveCurrent(),
  KeyX: () => setUi(ui.open && ui.tab === 'affixes' ? { open: false } : { open: true, tab: 'affixes' }).then(() => { if (ui.open) pool.focus(); }),
  KeyQ: () => focusEl('.search-select input'),
  KeyA: () => {
    if (document.querySelector('.toggle-search-btn .collapsed')) document.querySelector('.toggle-search-btn').click();
    setTimeout(() => focusEl('.filter-select-mutate input'), 50);
  },
};

/* Called after every page change: follow navigation and record executed searches. */
// "Find similar" on a search result: a new tab with the search, where the panel shows the item to pick from.
export async function findSimilar(item) {
  const { live, ...loc } = here();
  const query = similarQuery(item, loc.state && await decodeState(loc.state)), state = await encodeState(query);
  await store.passItem(gist(query), item);
  window.open(M.buildUrl({ ...loc, state }, null, false), '_blank', 'noopener');
}
async function showPassedItem() {
  const state = here()?.state, query = state && await decodeState(state), item = query && await store.takeItem(gist(query));
  if (!item) return;
  await setUi({ open: true, tab: 'affixes' });
  pool.showItem(item);
}

export function tick() {
  if (!panel) return;
  if (location.href !== lastHref) { lastHref = location.href; if (!editing && !menu && !dragId) render(); }
  if (ui.open && ui.tab === 'affixes') pool.render();
  const first = document.querySelector('.resultset .row[data-id]')?.dataset.id || null;
  if (first === lastFirst) return;
  lastFirst = first;
  const cur = first && capture();
  if (!cur) return;
  const entry = { ...cur, name: M.autoName(readSearchName(), cur.snap, t('bmUntitled')), at: Date.now() };
  store.update((d) => { d.history = M.addHistory(d.history, entry); });
}

export async function initPanel() {
  if (host) return;
  host = document.createElement('div');
  const css = await (await fetch(RT.getURL('src/bookmarks/panel.css'))).text();
  [data, ui] = await Promise.all([store.load(), store.loadUi()]);
  const tabButton = (key, label) => h('button', { type: 'button', role: 'tab', 'data-tab': key, onclick: () => setUi({ tab: key }) }, label);
  tabBtn = h('button', { type: 'button', class: 'tab', title: 'Alt+B', onclick: () => setUi({ open: true }) }, t('bmTitle'));
  bar = h('div', { class: 'bar' },
    h('button', { type: 'button', class: 'save', title: 'Alt+S', ...saveHandlers(null) }, t('bmSave')),
    h('button', { type: 'button', class: 'icon-btn', title: t('bmNewFolder'), 'aria-label': t('bmNewFolder'), onclick: () => addFolder() }, '📁'),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('bmMenu'), onclick: (e) => openMenu(e.currentTarget, [[t('bmExport'), exportFile], [t('bmImport'), importFile]]) }, '⋯'));
  list = h('div', { class: 'list' });
  list.addEventListener('scroll', () => { hideTip(); closeMenu(); });
  // dropping on the empty space moves to the end of the root
  list.addEventListener('dragover', (e) => { if (dragId) { e.preventDefault(); clearDrop(); } });
  list.addEventListener('drop', (e) => { if (dragId) { e.preventDefault(); const id = dragId; dragId = null; change((d) => { M.move(d.tree, id, null); }); } });
  pool = createPoolView({ h, toast, sets: { list: () => data.sets, change: (fn) => change((d) => fn(d)) } });
  toastEl = h('div', { class: 'toast', role: 'status', hidden: true });
  panel = h('div', { class: 'panel' },
    h('div', { class: 'head', role: 'tablist' }, tabButton('bookmarks', t('bmTitle')), tabButton('history', t('bmHistory')), tabButton('affixes', t('afTitle')),
      h('button', { type: 'button', class: 'close', 'aria-label': t('bmClose'), title: 'Alt+B', onclick: () => setUi({ open: false }) }, '×')),
    bar, list, pool.root,
    h('div', { class: 'keys' }, ...[['Alt+B', 'keyPanel'], ['Alt+S', 'keySave'], ['Alt+X', 'keyAffixes'], ['Alt+Q', 'keySearch'], ['Alt+A', 'keyStat']]
      .flatMap(([k, s], i) => [i ? ' · ' : '', h('kbd', {}, k), ` ${t(s)}`])),
    toastEl);
  root = h('div', { class: 'root' }, tabBtn, panel);
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.append(h('style', {}, css), root);
  document.body.append(host);

  // keep typing in our fields away from the site's own key handlers
  for (const type of ['keydown', 'keyup', 'keypress']) host.addEventListener(type, (e) => { if (!e.altKey) e.stopPropagation(); });
  shadow.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (menu) closeMenu(true); else hideTip(); } });
  document.addEventListener('pointerdown', (e) => {
    if (menu && !e.composedPath().includes(menu) && !e.composedPath().includes(menuOwner)) closeMenu();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.shiftKey || e.metaKey || e.repeat || !here()) return;
    const fn = HOTKEYS[e.code];
    if (fn) { e.preventDefault(); e.stopPropagation(); fn(); }
  }, true);
  store.onChange(async () => {
    data = await store.load();
    if (!editing && !menu && !dragId && !tip) render();
  });
  render();
  tick();
  await showPassedItem();
}
