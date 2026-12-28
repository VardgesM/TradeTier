/* Reading and writing the site's stat-filter rows. */
const TOKEN_RE = /^(explicit|implicit|pseudo|rune|augment|crafted|enchant|fractured|desecrated|sanctum|skill)\s+/i;

export function readTitle(titleEl) {
  const typeEl = titleEl.querySelector('.mutate-type');
  if (typeEl) {
    const cls = [...typeEl.classList].find((c) => c.startsWith('mutate-type-'));
    const text = [...titleEl.childNodes].filter((n) => n !== typeEl).map((n) => n.textContent).join(' ');
    return { type: cls ? cls.slice(12) : null, text: text.replace(/\s+/g, ' ').trim() };
  }
  const text = titleEl.textContent.replace(/\s+/g, ' ').trim();
  const m = TOKEN_RE.exec(text);
  return { type: m ? m[1].toLowerCase() : null, text: m ? text.slice(m[0].length) : text };
}

// Goes through the native setter so the site's framework notices the change.
export function setNativeValue(input, value) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, String(value));
  for (const type of ['input', 'change', 'blur']) input.dispatchEvent(new Event(type, { bubbles: true }));
}
