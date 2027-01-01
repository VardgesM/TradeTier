/*
 * Tier badges on search results.
 *
 * The site filters averaged mods by (low+high)/2, so a lucky lower-tier roll can pass a
 * tier filter. Each result line carries GGG's own tier and range; we show them against
 * the picked tier. Lines are matched by stat id (data-field="stat.explicit.stat_123"),
 * which works in every language; text matching is only a fallback.
 */
import { getSelections, subscribe } from './store.mjs';
import {
  templateToRegex, readRolls, parseLabels, sumLabelRanges, rollValue, rollPercentile, quality,
} from './detect-tier.mjs';
import { statNumber } from './stat-index.mjs';
import { freeSlots, ALLOWED } from './slots.mjs';
import { baseInText, profile, isOwnMod } from '../pool/pool.mjs';
import { itemFromResult } from '../pool/result-item.mjs';
import { t, getLang } from '../i18n.mjs';

const NS = 'poe2tf';
const LINES = '.item-mod--explicit, .item-mod--desecrated, .item-mod--fractured';
const ROWS = '.results .row, .resultset .row';
const squish = (s) => (s || '').replace(/\s+/g, ' ').trim();

function mk(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

let enabled = true;
let wrapEl = null;
let toggleEl = null;
let wrapLang = null;
let obs = null;
let timer = null;

function clearAll() {
  document.querySelectorAll(`.${NS}-badge`).forEach((b) => b.remove());
  document.querySelectorAll(`.${NS}-slots`).forEach((b) => b.remove());
  document.querySelectorAll(`.${NS}-host`).forEach((l) => l.classList.remove(`${NS}-host`));
}

function addBadge(line, { off, text, q, title }) {
  const b = mk('span', `${NS}-badge${off ? ` ${NS}-badge--off` : ''}`);
  b.appendChild(mk('span', `${NS}-badge-v`, `${off ? '▼' : '✓'} ${text}`));
  if (q) b.appendChild(mk('span', `${NS}-badge-q`, ` ·${t(q)}`));
  b.title = title;
  line.classList.add(`${NS}-host`);
  line.appendChild(b);
}

// What a line says about one selection, or null when there is nothing reliable to show.
export function judge(sel, text, labels) {
  const { entry } = sel;
  const count = entry.isAveraged ? 2 : 1;
  let rolls = readRolls(text, sel.regexes, count);
  // Inverted mods print "28% reduced" for a stored -28
  if (rolls && entry.inverted) rolls = rolls.map((v) => -Math.abs(v));
  const value = rolls && rollValue(rolls);
  const misses = value != null && (entry.inverted ? value > sel.fill : value < sel.fill);
  const ranges = sumLabelRanges(labels);

  if (sel.singleRange) {
    const pct = rolls && rollPercentile(rolls, ranges || entry.tiers[0].ranges, entry.inverted);
    return pct == null ? null : { off: misses, pct };
  }
  if (!labels.length) return null;
  const q = rolls && ranges ? quality(rollPercentile(rolls, ranges, entry.inverted)) : null;
  // The line's own tier has another range than ours: a different mod (e.g. a hybrid one).
  const ours = entry.tiers.find((x) => x.tier === labels[0].tier);
  const foreign = ranges && JSON.stringify(ours?.ranges) !== JSON.stringify(ranges);
  // Several mods summed into one line, a combined prefix+suffix ladder, or a ladder mixing
  // separate mods that are each "tier 1" in the game: GGG's tier
  // numbers don't correspond to ours, so compare the total with the filled value.
  if (labels.length > 1 || entry._combined || entry.mixed || foreign) {
    if (value == null) return null;
    return { off: misses, tier: labels.map((l) => `${l.affix}${l.tier}`).join('+'), q };
  }
  return { off: labels[0].tier > sel.tier, tier: `${t('T')}${labels[0].tier}`, q };
}

// The item's base by its name; names repeat on every pass over the results.
const bases = new Map();
function baseOf(name) {
  if (!bases.has(name)) bases.set(name, baseInText(name));
  return bases.get(name);
}

const AFFIXES = ['explicit', 'fractured', 'desecrated', 'crafted', 'mutated', 'veiled'].map((k) => `.item-mod--${k}`).join(', ');
// "Corrupted", "Mirrored", "Unidentified"… are lines without a class; of these only a split item can be crafted.
const canCraft = (popup) => [...popup.querySelectorAll('.item-popup__content > div:not([class]) > .lc')]
  .every((e) => /^(split|раздел)/i.test(squish(e.textContent)));

function addSlots(row) {
  const popup = row.querySelector('.item-popup--rare, .item-popup--magic');
  if (!popup || !canCraft(popup)) return;
  const base = baseOf(squish([...popup.querySelectorAll('.item-popup__header-line')].pop()?.textContent));
  if (!base) return;
  const mods = [...popup.querySelectorAll(AFFIXES)];
  const allowed = {};
  for (const e of popup.querySelectorAll('.item-mod [data-field]')) {
    const side = ALLOWED[statNumber(e.getAttribute('data-field'))];
    if (side) allowed[side] = (allowed[side] || 0) + (readRolls(squish(e.textContent), [], 1)?.[0] ?? NaN);
  }
  const free = freeSlots({
    rarity: popup.classList.contains('item-popup--rare') ? 'rare' : 'magic',
    cls: profile(base[2]).cls,
    isOwn: (id, side, ranges, level) => isOwnMod(base[2], id, side === 'P' ? 'prefix' : 'suffix', ranges, level),
    lines: mods.map((m) => ({ id: statNumber(m.querySelector('[data-field]')?.getAttribute('data-field')), label: squish(m.querySelector('.lc.l')?.textContent), name: squish(m.querySelector('.lc.r')?.textContent) })),
    allowed,
  });
  if (!free) return;
  const tag = mk('div', `${NS}-slots`);
  if (free.P || free.S) {
    tag.append(`${t('slotsFree')} `, ...[['P', 'slotsP'], ['S', 'slotsS']].filter(([k]) => free[k])
      .map(([k, key]) => mk('b', `${NS}-slots-${k.toLowerCase()}`, t(key, { n: free[k] }))));
  } else tag.textContent = t('slotsNone');
  tag.title = t('slotsTip');
  mods[mods.length - 1].after(tag);
}

// Stays put between passes: a button replaced under the mouse would lose its click.
let onSimilar = null;
const fieldLine = (mod) => {
  const main = mod.querySelector('[data-field]');
  return { field: main?.getAttribute('data-field'), text: squish(main?.textContent), label: squish(mod.querySelector('.lc.l')?.textContent) };
};
function similar(row) {
  const popup = row.querySelector('.item-popup');
  const rarity = ['unique', 'rare', 'magic'].find((r) => popup?.classList.contains(`item-popup--${r}`)) || 'normal';
  onSimilar(itemFromResult({
    names: [...popup.querySelectorAll('.item-popup__header-line')].map((e) => squish(e.textContent)), rarity,
    lines: [...popup.querySelectorAll('.item-mod')].map(fieldLine),
  }));
}
function addSimilar(row) {
  const place = row.querySelector('.right .details');
  let b = row.querySelector(`.${NS}-similar`);
  if (!place || !row.querySelector('.item-popup .item-mod [data-field^="stat."]')) { b?.remove(); return; }
  if (!b) {
    b = mk('button', `${NS}-similar`);
    b.type = 'button';
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); similar(row); });
    place.append(b);
  }
  if (b.textContent !== t('similar')) { b.textContent = t('similar'); b.title = t('similarTip'); }
}

function annotate() {
  const sels = getSelections();
  updateToggle();
  clearAll();
  document.querySelectorAll(ROWS).forEach(addSimilar);
  if (!enabled) return;
  document.querySelectorAll(ROWS).forEach(addSlots);
  if (!sels.length) return;
  const compiled = sels.map((s) => ({ ...s, regexes: [...s.templates].map(templateToRegex) }));

  for (const line of document.querySelectorAll(ROWS.split(', ').map((r) => `${r} :is(${LINES})`).join(', '))) {
    const main = line.querySelector('[data-field]');
    const num = statNumber(main?.getAttribute('data-field'));
    const text = squish((main || line).textContent);
    const labelEl = line.querySelector('.lc.l');
    const labels = labelEl ? parseLabels(labelEl.textContent, true) : parseLabels(line.textContent);
    const sel = compiled.find((s) => (num ? s.ids.has(num) : s.regexes.some((re) => re.test(text))));
    const r = sel && judge(sel, text, labels);
    if (!r) continue;
    addBadge(line, r.pct != null
      ? { off: r.off, text: `${r.pct}%`, title: t(r.off ? 'badgePctOff' : 'badgePctOk', { pct: r.pct }) }
      : {
        off: r.off, text: `≈${r.tier}`, q: r.q,
        title: t(r.off ? 'badgeOff' : 'badgeOk', { tier: r.tier }) + (r.q ? t('badgeQuality', { q: t(r.q) }) : ''),
      });
  }
}

// Our own writes must not re-trigger the observer.
function run() {
  obs.disconnect();
  try { annotate(); } finally {
    obs.observe(document.documentElement, { childList: true, subtree: true });
  }
}
function schedule() { clearTimeout(timer); timer = setTimeout(run, 200); }

function buildLegend() {
  const info = mk('span', `${NS}-legend`, 'ⓘ');
  info.tabIndex = 0;
  info.setAttribute('aria-label', t('legendTitle'));
  const tip = mk('span', `${NS}-legend-tip`);
  tip.appendChild(mk('div', `${NS}-legend-title`, t('legendTitle')));
  const row = (cls, sample, key) => {
    const r = mk('div', `${NS}-legend-row`);
    r.append(mk('b', cls, sample), document.createTextNode(` —${t(key)}`));
    tip.appendChild(r);
  };
  row(`${NS}-lg-on`, `✓ ≈${t('T')}1`, 'legendOk');
  row(`${NS}-lg-off`, `▼ ≈${t('T')}2`, 'legendOff');
  row(`${NS}-lg-q`, `·${t('low')} ·${t('mid')} ·${t('high')}`, 'legendQ');
  row(`${NS}-lg-on`, '✓ 82%', 'legendPct');
  row(`${NS}-lg-q`, t('slotsFree'), 'legendSlots');
  info.appendChild(tip);
  return info;
}

function paintToggle() {
  toggleEl.replaceChildren(mk('span', `${NS}-dot`, enabled ? '●' : '○'), ` ≈ ${t('badges')}`);
  toggleEl.classList.toggle('is-on', enabled);
  toggleEl.setAttribute('aria-pressed', String(enabled));
}

function buildToggle() {
  wrapEl?.remove();
  wrapLang = getLang();
  toggleEl = mk('button', `${NS}-results-toggle`);
  toggleEl.type = 'button';
  toggleEl.title = t('badgesTitle');
  paintToggle();
  toggleEl.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    enabled = !enabled;
    paintToggle();
    run();
  });
  wrapEl = mk('span', `${NS}-toggle-wrap`);
  wrapEl.append(toggleEl, buildLegend());
}

function updateToggle() {
  if (!wrapEl || wrapLang !== getLang()) buildToggle();
  // Next to the site's "Clear" button, or floating if the layout has changed
  const anchor = document.querySelector('.controls .clear-btn, .clear-btn');
  wrapEl.classList.toggle('is-docked', !!anchor);
  if (anchor) {
    if (wrapEl.nextElementSibling !== anchor) anchor.before(wrapEl);
  } else if (wrapEl.parentElement !== document.body) document.body.appendChild(wrapEl);
  wrapEl.hidden = !document.querySelector(ROWS);
}

export function initResults(openSimilar) {
  onSimilar = openSimilar;
  obs = new MutationObserver(schedule);
  subscribe(schedule);
  run();
}
