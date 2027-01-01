/* The site keeps a search in its address: base64url(gzip(JSON of the query)). */
const through = (bytes, stream) => new Response(new Blob([bytes]).stream().pipeThrough(stream));

// → the query, or null: the older addresses hold only a short id
export async function decodeState(state) {
  try {
    const bytes = Uint8Array.from(atob(state.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    return JSON.parse(await through(bytes, new DecompressionStream('gzip')).text());
  } catch { return null; }
}

// What the query is about, for comparing: the site soon rewrites the address in its own order.
export const gist = (q) => JSON.stringify([q?.name || '', q?.type?.option || q?.type || '',
  (q?.stats || []).flatMap((g) => g.filters.map((f) => [f.id, f.value?.min ?? '', f.value?.max ?? ''].join(' '))).sort()]);

export async function encodeState(query) {
  const bytes = new Uint8Array(await through(JSON.stringify(query), new CompressionStream('gzip')).arrayBuffer());
  return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
