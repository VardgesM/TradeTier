/*
 * Bookmark data: pure functions over { tree, history }, unit-tested without a browser.
 * folder: { id, kind:'folder', name, icon, open, children }
 * link:   { id, kind:'link', name, base, realm, league, pinned, state, live, done, snap }
 * snap (what the hover overlay shows): { props:[{label,value}], groups:[{title,filters:[…]}] }
 */
const NEW_BASE = /^https:\/\/pathofexile2\.com\/(?:[a-z]{2}\/)?trade$/;
const OLD_BASE = /^https:\/\/(?:www|ru)\.pathofexile\.com\/trade2$/;
export const isKnownBase = (b) => typeof b === 'string' && (NEW_BASE.test(b) || OLD_BASE.test(b));

export const ICONS = ['📁', '⚔️', '🏹', '🪄', '🛡️', '🪖', '🧤', '🥾', '💍', '📿', '💎', '🧪', '💰', '⭐', '🔥', '❄️', '⚡', '☠️'];
export const HISTORY_MAX = 50;

let seq = 0;
export const newId = () => `${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const emptyStore = () => ({ tree: [], history: [], sets: [] });

// A trade search address → its parts, or null. state is null until something is searched.
export function parseUrl(href) {
  let u;
  try { u = new URL(href); } catch { return null; }
  const m = /^((?:\/[a-z]{2})?\/trade2?)(?:\/search(?:\/([^/]+))?(?:\/([^/]+))?(?:\/([^/]+))?(\/live)?)?\/?$/.exec(u.pathname);
  if (!m) return null;
  const base = `https://${u.hostname}${m[1]}`;
  if (!isKnownBase(base)) return null;
  const dec = (s) => { try { return s ? decodeURIComponent(s) : null; } catch { return null; } };
  return { base, realm: dec(m[2]) || 'poe2', league: dec(m[3]), state: dec(m[4]), live: !!m[5] };
}

// Bookmarks follow the league that is open now unless pinned to their own.
export function buildUrl(link, currentLeague = null, live = link.live) {
  const league = (!link.pinned && currentLeague) || link.league;
  const parts = [link.realm || 'poe2', league, link.state].map(encodeURIComponent);
  return `${link.base}/search/${parts.join('/')}${live ? '/live' : ''}`;
}

export const sameSearch = (a, b) => !!(a && b && a.state && a.state === b.state && a.base === b.base);

export function* walk(nodes) {
  for (const n of nodes) { yield n; if (n.kind === 'folder') yield* walk(n.children); }
}
export function find(nodes, id) { for (const n of walk(nodes)) if (n.id === id) return n; return null; }
function listOf(nodes, id) {
  if (nodes.some((n) => n.id === id)) return nodes;
  for (const n of nodes) if (n.kind === 'folder') { const l = listOf(n.children, id); if (l) return l; }
  return null;
}

export function remove(tree, id) {
  const list = listOf(tree, id);
  return list ? list.splice(list.findIndex((n) => n.id === id), 1)[0] : null;
}

// where: 'into' a folder, 'before' / 'after' a node; an unknown target means the end of the root
export function insert(tree, node, targetId = null, where = 'into') {
  const target = targetId && find(tree, targetId);
  if (!target) tree.push(node);
  else if (where === 'into' && target.kind === 'folder') { target.children.push(node); target.open = true; }
  else {
    const list = listOf(tree, targetId);
    list.splice(list.indexOf(target) + (where === 'before' ? 0 : 1), 0, node);
  }
  return node;
}

export function move(tree, id, targetId, where) {
  const node = find(tree, id);
  if (!node || id === targetId) return false;
  if (node.kind === 'folder' && targetId && find(node.children, targetId)) return false; // into itself
  remove(tree, id);
  insert(tree, node, targetId, where);
  return true;
}

export function addHistory(history, entry) {
  const rest = history.filter((h) => !(sameSearch(h, entry) && h.league === entry.league));
  return [entry, ...rest].slice(0, HISTORY_MAX);
}

const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

// Name typed or picked in the search bar, else a short description of the filters.
export function autoName(searchName, snap, fallback) {
  if (clean(searchName)) return clean(searchName);
  const filters = snap.groups.flatMap((g) => g.filters).filter((f) => !f.off);
  const parts = [snap.props[0]?.value, ...filters.slice(0, 2).map((f) => clean(f.text.replace(/^[+\-]?#%?/, '')))].filter(Boolean);
  const name = parts.join(' · ') || fallback;
  return name.length > 70 ? `${name.slice(0, 69)}…` : name;
}

export function formatRange(min, max) {
  if (min !== '' && max !== '') return min === max ? `= ${min}` : `${min} … ${max}`;
  if (min !== '') return `≥ ${min}`;
  return max !== '' ? `≤ ${max}` : '';
}

/* Imported files are untrusted: rebuild every node from known fields only. */
const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const arr = (v, max = 200) => (Array.isArray(v) ? v.slice(0, max) : []);
export function cleanSnap(s) {
  return {
    props: arr(s?.props).map((p) => ({ label: str(p?.label), value: str(p?.value) })),
    groups: arr(s?.groups).map((g) => ({
      title: str(g?.title),
      filters: arr(g?.filters).map((f) => ({
        text: str(f?.text, 500), type: str(f?.type, 30), tier: str(f?.tier, 20),
        min: str(f?.min, 20), max: str(f?.max, 20), extra: str(f?.extra), off: !!f?.off,
      })),
    })),
  };
}
export function cleanNodes(nodes, depth = 0) {
  const out = [];
  for (const n of arr(nodes, 2000)) {
    if (n?.kind === 'folder' && depth < 20) {
      out.push({
        id: newId(), kind: 'folder', name: str(n.name) || '…', icon: ICONS.includes(n.icon) ? n.icon : ICONS[0],
        open: !!n.open, children: cleanNodes(n.children, depth + 1),
      });
    } else if (n?.kind === 'link' && isKnownBase(n.base) && str(n.state, 20000) && str(n.league)) {
      out.push({
        id: newId(), kind: 'link', name: str(n.name) || '…', base: n.base, realm: str(n.realm, 20) || 'poe2',
        league: str(n.league), state: str(n.state, 20000), pinned: !!n.pinned, live: !!n.live, done: !!n.done, snap: cleanSnap(n.snap),
      });
    }
  }
  return out;
}
// Saved groups of affixes, see src/pool/sets-view.mjs
const SET_KINDS = ['and', 'count', 'not', 'if', 'weight', 'weight2'];
export function cleanSets(sets) {
  return arr(sets, 500).filter((s) => SET_KINDS.includes(s?.kind)).map((s) => ({
    id: newId(), name: str(s.name) || '…', kind: s.kind, min: str(s.min, 20), max: str(s.max, 20),
    filters: arr(s.filters).map((f) => ({
      letter: str(f?.letter, 1), id: str(f?.id, 80) || null, en: str(f?.en, 500), ru: str(f?.ru, 500),
      pos: { en: Number(f?.pos?.en) || 0, ru: Number(f?.pos?.ru) || 0 },
      min: str(f?.min, 20), max: str(f?.max, 20), weight: str(f?.weight, 20), tier: str(f?.tier, 20),
    })),
  }));
}
export const parseSets = (text) => cleanSets(JSON.parse(text)?.sets);
export function parseImport(text) {
  const data = JSON.parse(text);
  if (data?.app !== 'tradetier' || !Array.isArray(data.tree)) throw new Error('not a TradeTier file');
  return cleanNodes(data.tree);
}
export const exportText = (tree, sets = []) => JSON.stringify({ app: 'tradetier', version: 1, tree, sets }, null, 1);
