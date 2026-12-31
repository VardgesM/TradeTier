/*
 * Text read off a picture of an item → a clean item text for parseItem(). Pure, no DOM.
 * Reading makes mistakes, so lines are matched to the known wordings by similarity, and only
 * the numbers are taken from the picture.
 */
import { norm } from '../content/detect.mjs';
import * as Pool from './pool.mjs';

const N = String.raw`\d+(?:[.,]\d+)?`;
const NUM = new RegExp(String.raw`[+-]?${N}(?:\s?[([{]-?${N}\s?[-–—]\s?-?${N}[)\]}])?`, 'g');
const letters = (s) => norm(s).replace(/ё/g, 'е').replace(/[^a-zа-я]/g, '');
const FLIP = [['increased', 'reduced'], ['more', 'less'], ['увеличение', 'уменьшение'], ['повышение', 'снижение'], ['повышение', 'понижение'], ['больше', 'меньше'], ['faster', 'slower'], ['быстрее', 'медленнее']];
const PROPERTY = /^[^\d:]{3,}:/; // "Critical Hit Chance: 7.40%", "Requires: Level 60"; no mod is worded like that
// The game's detailed tooltip names the kind above a mod: Fractured Suffix Modifier "of …" (Tier: 1)
const HEADER = /modifier|префикс|суффикс|(tier|уровень|rank|ранг)\s*[:;.]?\s*\d+\s*\)/i;
const KIND = [[/fractured|расколот/i, 'fractured'], [/desecrated|очерн/i, 'desecrated'], [/crafted|ремеслен/i, 'crafted'], [/implicit|собственн/i, 'implicit'], [/corrupt|оскверн|enchant|зачаров/i, 'enchant']];
const GOOD = 0.8;

// Edit distance, given up once it exceeds `max`. With `inside`, `a` may sit anywhere in `b`.
function distance(a, b, max, inside = false) {
  let prev = new Uint16Array(b.length + 1), cur = new Uint16Array(b.length + 1);
  if (!inside) for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1));
      if (cur[j] < low) low = cur[j];
    }
    if (low > max) return Infinity;
    [prev, cur] = [cur, prev];
  }
  return inside ? Math.min(...prev) : prev[b.length];
}

let known = null, knownFor = null;
// Every wording a mod line can have: { text with #, letters, n: how many numbers }
function wordings() {
  const list = Pool.wordings();
  if (knownFor === list) return known;
  const seen = new Map();
  for (const w of list) {
    const text = w.replace(/ \((Local|На предмете)\)$/, '');
    const put = (x) => { const key = letters(x); if (key.length > 3 && !seen.has(x)) seen.set(x, { text: x, key, n: (x.match(/#/g) || []).length }); };
    put(text);
    for (const [good, bad] of FLIP) if (text.includes(good)) put(text.replace(good, bad));
  }
  knownFor = list;
  return (known = [...seen.values()]);
}

function bestWording(line) {
  const key = letters(line), nums = line.match(NUM) || [];
  if (key.length < 4) return null;
  let best = null, score = GOOD;
  for (const w of wordings()) {
    const size = Math.max(key.length, w.key.length), max = Math.floor(size * (1 - score));
    if (Math.abs(key.length - w.key.length) > max) continue;
    const s = 1 - distance(key, w.key, max) / size - (w.n > nums.length ? 0.1 : 0); // a wording needs its numbers
    if (s > score || (s === score && best && Math.abs(w.n - nums.length) < Math.abs(best.w.n - nums.length))) { best = { w, nums, score: s }; score = s; }
  }
  return best;
}

// The site prints P1, S3 … to the left of a mod; the reader turns them into "$1", "Pi", "82".
const unlabelled = (line) => line.replace(/^\W*[PpSs$РрБ85][0-9iIl|оОoO]{1,2}[.,]?\s+(?=\S)/, '');

function baseOf(lines) {
  let best = null;
  for (const line of lines) {
    const text = letters(line);
    for (const b of Pool.baseList()) for (const name of [b[0], b[1]]) {
      const key = letters(name);
      if (key.length < 4 || key.length > text.length + 2) continue;
      const max = Math.floor(key.length * 0.2), d = distance(key, text, max, true);
      if (d <= max && (!best || key.length - 3 * d > best.rank)) best = { b, name, rank: key.length - 3 * d };
    }
  }
  return best;
}

/** → { text, found, missed: lines that look like mods but aren't known } or null when nothing is recognised */
export function itemFromPicture(raw) {
  const lines = String(raw).split('\n').map((l) => l.replace(/[“”«»]/g, '"').trim()).filter((l) => letters(l).length > 2);
  const mods = [], missed = [];
  let first = -1, kind = '';
  for (let i = 0; i < lines.length; i++) {
    if (HEADER.test(lines[i])) { if (first < 0) first = i; kind = KIND.find(([re]) => re.test(lines[i]))?.[1] || ''; continue; }
    if (PROPERTY.test(lines[i])) continue;
    let hit = null, used = 0;
    // a long mod is wrapped onto several lines
    for (let n = 1; n <= 3 && i + n <= lines.length; n++) {
      if (n > 1 && (HEADER.test(lines[i + n - 1]) || PROPERTY.test(lines[i + n - 1]))) break;
      const joined = lines.slice(i, i + n).join(' ');
      for (const l of new Set([joined, unlabelled(joined)])) {
        const m = bestWording(l);
        if (m && (!hit || m.score > hit.score + (n > used ? 0.02 : 0))) { hit = m; used = n; }
      }
    }
    if (!hit) { if (first >= 0 && /\d/.test(unlabelled(lines[i])) && !/^\W*[b6в8]\s?\/\s?[o0о]/i.test(lines[i])) missed.push(lines[i]); continue; }
    if (first < 0) first = i;
    // numbers in reading order; extra ones come from noise in front of the mod
    let nums = hit.nums.map((x) => x.replace(/,/g, '.').replace(/\s/g, '').replace(/[–—]/g, '-').replace(/[[{]/, '(').replace(/[\]}]/, ')'));
    if (hit.w.n && nums.length === hit.w.n * 3) nums = nums.filter((_, x) => x % 3 === 0); // the brackets of 91(91-96) were lost
    nums = nums.slice(-hit.w.n || nums.length);
    let k = 0;
    mods.push({ kind, text: hit.w.text.replace(/([+-]?)#/g, (_, sign) => { const v = nums[k++] ?? '#'; return sign && /^\d/.test(v) ? sign + v : v; }) });
    i += used - 1;
  }
  if (!mods.length) return null;
  const base = baseOf(first > 0 ? lines.slice(0, first) : lines.slice(0, 4));
  // implicits come first, and only the base says which mods those are
  const own = new Set(base ? Pool.affixesOf([base.b[2]], 'i', base.b).map((a) => a.id) : []);
  for (const m of mods) {
    if (m.kind) break;
    const plain = m.text.replace(NUM, '#'), id = [...Pool.idsOfText('i', plain)].find((x) => own.has(x));
    if (!id || !own.delete(id)) break;
    m.kind = 'implicit';
  }
  const name = base ? base.name : lines[0];
  return { text: ['Rarity: Rare', name, '--------', ...mods.map((m) => m.text.split('\n').map((l) => l.trim() + (m.kind ? ` (${m.kind})` : '')).join('\n'))].join('\n'), found: mods.length, missed };
}
