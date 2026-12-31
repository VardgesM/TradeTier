/* Finding out more about a picture's lines than their text. Pure. */

/*
 * The name and base above the item's properties, without the ornaments beside them: those spoil the
 * reading of these two lines, so this part is read once more on its own. → { left, top, width, height }
 */
export function header(width, height, lines) {
  const first = lines.find((l) => /\p{L}{4}[^:]*:.*[\p{L}\d]{2}|[+-]\d|\d%/u.test(l.text)), mods = lines.filter((l) => /\d/.test(l.text) && l.box[2] - l.box[0] > width * 0.15);
  const mid = mods.map((l) => (l.box[0] + l.box[2]) / 2).sort((a, b) => a - b)[mods.length >> 1] ?? width / 2;
  const left = Math.round(Math.max(0, mid - width * 0.27)), right = Math.round(Math.min(width, mid + width * 0.27));
  return { left, top: 0, width: right - left, height: Math.min(height, Math.max(60, Math.round(first ? first.box[1] : height / 4))) };
}

/*
 * Wipes long straight lines off the grey picture (dark text on white): between the frames Path of Building
 * draws, a line of text standing alone isn't seen as text. `grey`: one byte per pixel, changed in place.
 */
export function unframe(grey, width, height) {
  const wipe = (count, length, need, at) => {
    const runs = [];
    for (let a = 0; a < count; a++) for (let b = 0, from = 0; b <= length; b++) {
      if (b < length && grey[at(a, b)] < 25) continue;
      if (b - from >= need) runs.push([a, from, b]);
      from = b + 1;
    }
    for (const [a, from, to] of runs) for (let x = Math.max(0, a - 3); x <= Math.min(count - 1, a + 3); x++) for (let b = from; b < to; b++) grey[at(x, b)] = 255;
  };
  wipe(height, width, Math.max(240, width * 0.3), (y, x) => y * width + x);
  wipe(width, height, 150, (x, y) => y * width + x);
}

/*
 * What kind of mod a line is, by its colour: the game writes runes, enchantments and crafted mods
 * in pale blue and fractured ones in gold, everything else in blue.
 * `boxes`: [x0, y0, x1, y1] of each line in the RGBA picture → 'pale' | 'white' | 'gold' | 'grey' | '' for each.
 */
export function tones({ data, width }, boxes) {
  const colours = boxes.map(([x0, y0, x1, y1]) => {
    const px = [], step = Math.max(1, Math.round((y1 - y0) / 20));
    for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
      const i = (y * width + x) * 4;
      px.push([data[i], data[i + 1], data[i + 2], Math.max(data[i], data[i + 1], data[i + 2])]);
    }
    if (!px.length) return [0, 0, 0];
    // the brightest tenth is the inside of the letters, without their soft edges and the background
    const top = px.sort((a, b) => b[3] - a[3]).slice(0, Math.max(1, Math.ceil(px.length / 10)));
    return [0, 1, 2].map((c) => top.map((p) => p[c]).sort((a, b) => a - b)[top.length >> 1]);
  });
  const isBlue = ([r, g, b]) => b > 100 && b > r * 1.15 && b >= g;
  // the site's own cards use a paler shade of the same blue, visible only next to the ordinary one
  const reds = colours.filter(isBlue).map(([r, , b]) => r / b).sort((a, b) => a - b), usual = reds[reds.length >> 2];
  return colours.map((c) => {
    const [r, g, b] = c;
    if (r > 110 && g / r > 0.75 && g / r < 0.97 && b / r > 0.45 && b / r < 0.72) return 'gold';
    if (reds.length > 2 && Math.max(r, g, b) < 190 && Math.max(r, g, b) - Math.min(r, g, b) < 16) return 'grey'; // names of properties, reminders
    if (reds.length > 2 && usual < 0.75 && Math.min(r, g, b) > 185 && r / b > 0.75) return 'white'; // the pale one on a brighter screen, or something shining through
    if (isBlue(c) && b > 185 && r / b > 0.58 && ((g - r) / b > 0.08 || (usual < 0.57 && r / b - usual > 0.12))) return 'pale';
    return '';
  });
}
