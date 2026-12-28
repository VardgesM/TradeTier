/* The number in a trade stat id is a hash of the game's internal stat names:
 * murmur2 over the murmur2 of each name. It tells apart filters with identical wording
 * (local vs global critical hit chance, the three "more Spell Damage" stats…). */
function murmur2(bytes, seed) {
  const M = 0x5bd1e995;
  let h = (seed ^ bytes.length) >>> 0, i = 0;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  for (; bytes.length - i >= 4; i += 4) {
    let k = Math.imul(dv.getUint32(i, true), M);
    k ^= k >>> 24;
    h = Math.imul(h, M) ^ Math.imul(k, M);
  }
  const rest = bytes.length - i;
  if (rest) {
    for (let j = rest - 1; j >= 0; j--) h ^= bytes[i + j] << (8 * j);
    h = Math.imul(h, M);
  }
  h ^= h >>> 13;
  h = Math.imul(h, M);
  return (h ^ (h >>> 15)) >>> 0;
}
export function tradeHash(names) {
  const buf = new Uint8Array(names.length * 4), dv = new DataView(buf.buffer);
  names.forEach((n, i) => dv.setUint32(i * 4, murmur2(new TextEncoder().encode(n), 0xc58f1a7b), true));
  return String(murmur2(buf, 0x02312233));
}
// every run of consecutive stats, since one text line can describe several of them
export function hashesOf(stats) {
  const out = new Set();
  for (let a = 0; a < stats.length; a++) for (let b = a + 1; b <= stats.length; b++) out.add(tradeHash(stats.slice(a, b)));
  return out;
}
