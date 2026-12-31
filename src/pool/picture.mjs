/*
 * Text read off a picture of an item → a clean item text for parseItem(). Pure, no DOM.
 * Reading makes mistakes, so lines are matched to the known wordings by similarity, and only
 * the numbers are taken from the picture.
 */
import { norm } from '../content/detect.mjs';
import * as Pool from './pool.mjs';
import { match, SKILL } from './item.mjs';

const N = String.raw`\d+(?:[.,]\d+)?`;
const NUM = new RegExp(String.raw`(?:(?<!\d)[+-])?${N}(?:\s?[([{]-?${N}(?:\s?[-–—]\s?-?${N})?[)\]}])?`, 'g');
const letters = (s) => norm(s).replace(/ё/g, 'е').replace(/[^a-zа-я]/g, '');
const FLIP = [['increased', 'reduced'], ['more', 'less'], ['увеличение', 'уменьшение'], ['повышение', 'снижение'], ['повышение', 'понижение'], ['больше', 'меньше'], ['faster', 'slower'], ['быстрее', 'медленнее']];
const PROPERTY = /^(?!\W*(bonded|связан|grants skill|дарует умение))[^\d:;]{3,}[:;]/i; // "Critical Hit Chance: 7.40%", "Requires: Level 60"; of the mods only "Bonded: …" and "Grants Skill: …" are worded like that
// … and the same with the colon lost
const VALUE = /^.{0,4}?(critical hit chance|evasion rating|energy shield|armour|block chance|chance to block|attacks per second|шанс критического удара|уклонение|энергетический щит|броня)\W*\d[\d.,]*\W*$/i;
// The game's detailed tooltip names the kind above a mod: Fractured Suffix Modifier "of …" (Tier: 1)
const HEADER = /(?<!explicit \S{3,12} )modifier(?!s\b| allowed| magnitudes)|префикс|суффикс|(tier|уровень|rank|ранг)\s*[:;.]?\s*\d+\s*\)/i;
const KIND = [[/fractured|расколот/i, 'fractured'], [/desecrated|очерн/i, 'desecrated'], [/crafted|ремеслен/i, 'crafted'], [/implicit|собственн/i, 'implicit'], [/corrupt|оскверн|enchant|зачаров/i, 'enchant']];
// … and it writes the kind to the left of the mod itself when the names are hidden
const LABEL = /^.{0,6}?(prefix|suffix|implicit|unique|префикс|суффикс|собственн\S*|уникальн\S*)\s+(?!modifier)(?=[^"(]*\d)/i;
const isHeader = (line) => HEADER.test(line) && !LABEL.test(line);
// Path of Building: notes beside a mod, and what changes when the item is put on
const NOTE = /\s*\(not support.*$/i, NOTE_END = /^\W*(supported |in )*pob yet\W*$/i;
const COMPARED = /^\W*(equipping|removing) this item|\bwill give you|^\W*\(?replacing |^\W*tip: |^\W{0,3}[+-][\d,.]+%? .*\([+-][\d.,]+%\)\W*$/i;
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
    const put = (x) => { const key = letters(x); if (key.length > 3 && !seen.has(x)) seen.set(x, { text: x, key, n: (x.match(/#/g) || []).length, fixed: x.match(/\d+/g) || [] }); };
    put(text);
    if (/# additional \w+s\b/.test(text)) put(text.replace(/# additional (\w+)s\b/, 'an additional $1'));
    for (const pair of FLIP) for (const [from, to] of [pair, [...pair].reverse()]) if (text.includes(from)) put(text.replace(from, to));
  }
  knownFor = list;
  return (known = [...seen.values()]);
}

// Mods of time-lost jewels share a long beginning, so what is granted has to be alike too. The same with names of passives and skills.
const GRANT = /^.*(alsogrant|такжедают|также|allocates|активирует|grantsskilllevel|даруетумение)/;
function sameGrant(a, b) {
  const x = GRANT.exec(a), y = GRANT.exec(b);
  if (!x || !y) return true;
  const p = a.slice(x[0].length), q = b.slice(y[0].length), size = Math.max(p.length, q.length), max = Math.floor(size * (1 - GOOD));
  return distance(p, q, max) <= max;
}

function bestWording(line) {
  const key = letters(line), nums = line.match(NUM) || [];
  if (key.length < 4) return null;
  let best = null, score = GOOD;
  for (const w of wordings()) {
    const size = Math.max(key.length, w.key.length), max = Math.floor(size * (1 - score));
    if (Math.abs(key.length - w.key.length) > max) continue;
    if (w.fixed.length && !w.fixed.every((d) => (line.match(/\d+/g) || []).includes(d))) continue; // "per 10 Dexterity" isn't "per 20"
    const s = 1 - distance(key, w.key, max) / size - (w.n > nums.length ? 0.1 : 0); // a wording needs its numbers
    if (s >= score && !sameGrant(key, w.key)) continue;
    if (s > score || (s === score && best && Math.abs(w.n - nums.length) < Math.abs(best.w.n - nums.length))) { best = { w, nums, score: s }; score = s; }
  }
  return best;
}

// The site prints P1, S3 … to the left of a mod; the reader turns them into "$1", "Pi", "82".
const unlabelled = (line) => line.replace(/^\W*[PpSs$РрБ85][0-9iIl|оОoO]{1,2}[.,]?\s+(?=\S)/, '');

// The same line without what the reader took for text around it: "PREFIX", "Fr", "ee |".
function trimmed(line) {
  const words = line.replace(/\s[—–-]\s*(unscalable value|неизменяемое значение).*$/i, '').replace(/^.{0,6}?(prefix|suffix|implicit|unique|префикс|суффикс|собственн\S*|уникальн\S*)\s+/i, '')
    .replace(/^[^+\d-]{1,20}(?=[+-]?\d)/, (s) => (s.trim().split(/\s+/).every(isJunk) ? '' : s)).split(/\s+/);
  while (words.length > 2 && !/\d/.test(words.at(-1)) && letters(words.at(-1)).length < 3) words.pop();
  return words.join(' ');
}

// The same without trailing "words" no mod has: what's behind or beside the item.
let words = null, wordsFor = null;
function isJunk(word) {
  const list = wordings();
  if (wordsFor !== list) { words = new Set(list.flatMap((w) => w.text.split(/\s+/).map(letters))); wordsFor = list; }
  return !/\d%?$/.test(word) && (letters(word).length < 3 || !words.has(letters(word)));
}
function withoutJunk(line) {
  const out = line.replace(LABEL, '').split(/\s+/);
  while (out.length > 2 && isJunk(out.at(-1))) out.pop();
  return out.join(' ');
}

function baseOf(lines) {
  let best = null;
  for (const line of lines) {
    if (/\p{L}{4}[^:]*:.*[\p{L}\d]{2}/u.test(line)) continue; // "Ring: Item Level 81", and there is a base named Ring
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

// Which of the line's numbers belong to the mod: those with the wording's own words around them. Others are
// noise and marks beside the mod, "P1" or "T3", which the reader also turns into plain numbers.
function numbersOf(line, w) {
  const all = [...line.matchAll(NUM)];
  if (!w.n || all.length <= w.n) return all.map((m) => m[0]);
  const parts = w.text.split('#').map(letters);
  // the brackets of 91(91-96) were lost: three numbers for each one
  const step = all.length >= w.n * 3 && all.some((m, i) => /^\s*$/.test(line.slice(m.index + m[0].length, all[i + 1]?.index)) && /^\s*[-–—]?\s*$/.test(line.slice(all[i + 1]?.index + all[i + 1]?.[0].length, all[i + 2]?.index)) && all[i + 2]) ? 3 : 1;
  let best = null;
  for (let i = 0; i + (w.n - 1) * step < all.length; i++) {
    const own = Array.from({ length: w.n }, (_, k) => all[i + k * step]);
    let cost = 0, from = 0;
    own.forEach((m, k) => { cost += distance(letters(line.slice(from, m.index)), parts[k], 99); from = m.index + m[0].length; });
    cost += distance(letters(line.slice(from)), parts[w.n], 99);
    if (!best || cost < best.cost || (cost === best.cost && step === 1)) best = { cost, own };
  }
  return best.own.map((m) => m[0]);
}

// words, not the inventory behind the tooltip read as letters
const isText = (line) => /^\W*([+-]\d|\d+%)/.test(line) || (line.match(/\p{L}{4,}/gu) || []).length > 1 && line.match(/\p{L}/gu).length > line.replace(/\s/g, '').length * 0.6;

/*
 * Reads a picture in the site's language, then in the other one when that isn't enough: the game may be in
 * another language, or a Russian item may have an English name. `read(lang)` → what itemFromPicture() takes.
 */
export async function readItem(read, order) {
  let best = null, from = null;
  const names = [];
  for (const lang of order) {
    const raw = await read(lang), got = itemFromPicture(raw);
    names.push(...raw.head, ...raw.lines.slice(0, 4).map(([l]) => l));
    if (got && (!best || got.found > best.found || (got.found === best.found && got.base && !best.base))) { best = got; from = raw; }
    if (best?.found >= 2 && best.base) return best;
  }
  return best && !best.base ? itemFromPicture({ lines: from.lines, head: names }) : best;
}

/** `raw`: the text, or { lines: [[text, tone]], head: [text] } from ocr/ocr.mjs → { text, found, base: is it known, missed: lines that look like mods but aren't known } or null when nothing is recognised */
const OLD_IMPLICITS = new Set(['275498888', '1416292992', '3885405204', '1980802737', '1967051901']);
export function itemFromPicture(raw) {
  const all = (raw.lines || String(raw).split('\n').map((l) => [l, ''])).map(([l, tone]) => [l.replace(/[“”«»]/g, '"').replace(NOTE, '').trim(), tone]).filter(([l]) => letters(l).length > 2 && !NOTE_END.test(l));
  const end = all.findIndex(([l]) => COMPARED.test(l));
  const read = end < 0 ? all : all.slice(0, end), lines = read.map(([l]) => l);
  const mods = [], missed = [];
  let first = -1, kind = '', allocates = false;
  for (let i = 0; i < lines.length; i++) {
    if (isHeader(lines[i])) { if (first < 0) first = i; kind = KIND.find(([re]) => re.test(lines[i]))?.[1] || ''; continue; }
    if (PROPERTY.test(lines[i]) || VALUE.test(lines[i])) continue;
    // Path of Building lists what the allocated passive does under its name, in grey
    if (allocates && read[i][1] === 'grey') continue;
    allocates = /^\W*allocates /i.test(lines[i]);
    let hit = null, used = 0;
    // a long mod is wrapped onto several lines
    for (let n = 1; n <= 3 && i + n <= lines.length; n++) {
      if (n > 1 && (isHeader(lines[i + n - 1]) || PROPERTY.test(lines[i + n - 1]))) break;
      const joined = lines.slice(i, i + n).map((l, k) => (k ? l.replace(/^\W*bonded: /i, '') : l)).join(' ');
      const cut = n === 1 && trimmed(joined);
      for (const l of new Set([joined, unlabelled(joined), joined.replace(LABEL, ''), ...(cut ? [cut] : [])])) {
        const m = bestWording(l);
        if (m && l === cut && l !== joined && m.score < 0.9) continue; // a mod cut off by the picture's edge isn't a shorter mod
        if (m && l !== joined) m.score -= 0.005; // as read, if that's just as good
        if (m && (!hit || m.score > hit.score + (n > used ? 0.02 : 0))) { hit = m; hit.line = l; used = n; }
      }
    }
    if (!hit) {
      const cut = withoutJunk(lines[i]), next = i + 1 < lines.length && withoutJunk(`${cut} ${lines[i + 1]}`);
      for (const [l, n] of [[cut, 1], [next, 2]]) {
        const m = !hit && l && l !== lines[i] && bestWording(l);
        if (m && m.score >= 0.93 && m.nums.length >= m.w.n) { hit = m; hit.line = l; used = n; }
      }
    }
    // "Jewel" and the mod below it aren't one mod
    if (used > 1 && lines.slice(i + 1, i + used).some((l) => bestWording(l)?.score > hit.score)) hit = null;
    if (!hit) { if (first >= 0 && /\d/.test(unlabelled(lines[i])) && isText(lines[i]) && !/^\W*[b6в8]\s?\/\s?[o0о]/i.test(lines[i])) missed.push(lines[i]); continue; }
    if (first < 0) first = i;
    const nums = numbersOf(hit.line, hit.w).map((x) => x.replace(/,/g, '.').replace(/\s/g, '').replace(/[–—]/g, '-').replace(/[[{]/, '(').replace(/[\]}]/, ')').replace(/\([^-()]+\)$/, ''));
    let k = 0;
    mods.push({ kind: SKILL.test(hit.w.text) ? 'skill' : kind, tone: read[i][1], text: hit.w.text.replace(/([+-]?)#/g, (_, sign) => { const v = nums[k++] ?? '#'; return sign && /^\d/.test(v) ? sign + v : v; }) });
    i += used - 1;
  }
  if (!mods.length) return null;
  const base = baseOf([...(raw.head || []), ...(first > 0 ? lines.slice(0, first) : lines.slice(0, 4))]);
  // Without headers the kind shows in the colour. Pale: runes and enchantments above the mods, crafted ones among them.
  const known = (letter, m) => !!match(letter, m.text, null);
  // "Bonded: …" is found on runes only, so everything above it is one as well
  const bonded = mods.map((m) => /^(bonded|связан\S*):/i.test(m.text));
  let top = mods.findIndex((m, i) => m.kind !== 'skill' && m.tone !== 'pale' && m.tone !== 'white' && !bonded[i]);
  if (top < 0) top = mods.length;
  top = Math.max(top, bonded.lastIndexOf(true) + 1);
  mods.forEach((m, i) => {
    if (m.kind) return;
    if (m.tone === 'gold' && known('f', m)) m.kind = 'fractured';
    else if (m.tone === 'pale' || i < top) m.kind = (i < top ? [['r', 'rune'], ['h', 'enchant']] : [['m', 'crafted']]).find(([l]) => known(l, m))?.[1] || '';
  });
  // implicits come first, and only the base says which mods those are
  const own = new Set(base ? Pool.affixesOf([base.b[2]], 'i', base.b).map((a) => a.id) : []);
  let old = !!base; // what bases had before: the limit of quality, charm slots, additional arrows, projectiles and bolts
  for (const m of mods) {
    if (['rune', 'enchant', 'skill'].includes(m.kind)) continue;
    if (m.kind) break;
    const id = [...Pool.idsOfText('i', m.text.replace(NUM, '#'))].find((x) => own.has(x)), any = !id && old && match('i', m.text, null)?.filter.id;
    if (!id && !OLD_IMPLICITS.has(any)) break;
    if (id) own.delete(id);
    old = any === '1416292992'; // belts have the slots and another one
    m.kind = 'implicit';
  }
  // some mods are never anything but implicit
  for (const m of mods) if (!m.kind && !known('e', m) && known('i', m)) m.kind = 'implicit';
  const name = base ? base.name : lines[0];
  return { text: ['Rarity: Rare', name, '--------', ...mods.map((m) => m.text.split('\n').map((l) => l.trim() + (m.kind && m.kind !== 'skill' ? ` (${m.kind})` : '')).join('\n'))].join('\n'), found: mods.length, base: !!base, missed };
}
