/* Reads the current search from the page for a bookmark's name and hover overlay. */
const squish = (s) => (s || '').replace(/\s+/g, ' ').trim();
const ownText = (el) => squish([...(el?.childNodes || [])].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' '));

export function readSearchName(doc = document) {
  const sb = doc.querySelector('.multiselect.search-select');
  if (!sb) return '';
  // typed but not picked yet, or the committed item / free-text search
  return squish(sb.querySelector('input')?.value) || squish(sb.querySelector('.multiselect__single')?.textContent);
}

const optionText = (sel) => squish(sel.querySelector('.multiselect__single')?.textContent)
  || squish(sel.querySelector('input')?.placeholder);

export function readSnapshot(doc = document) {
  const snap = { props: [], groups: [] };
  for (const group of doc.querySelectorAll('.filter-group')) {
    const isStats = !!group.querySelector('.filter-select-mutate, .mutate-type');
    if (!isStats) {
      if (!group.classList.contains('expanded')) continue;
      for (const f of group.querySelectorAll('.filter-property')) {
        const values = [...f.querySelectorAll('.multiselect.modified')].map(optionText);
        const [min, max] = f.querySelectorAll('input.minmax');
        if (min?.value) values.push(`≥ ${min.value}`);
        if (max?.value) values.push(`≤ ${max.value}`);
        for (const i of f.querySelectorAll('input.text, input.socket')) if (i.value) values.push(i.value);
        if (values.length) snap.props.push({ label: ownText(f.querySelector('.filter-title')), value: values.join(' ') });
      }
      continue;
    }
    const header = group.querySelector('.filter-group-header');
    const groupOff = !!header?.querySelector('.toggle-btn.off');
    const [gMin, gMax] = header?.querySelectorAll('input.minmax') || [];
    const range = [gMin?.value && `≥ ${gMin.value}`, gMax?.value && `≤ ${gMax.value}`].filter(Boolean).join(' ');
    const filters = [];
    for (const row of group.querySelectorAll('.filter-group-body .filter.full-span')) {
      const title = row.querySelector('.filter-title');
      const typeEl = title?.querySelector('.mutate-type');
      if (!typeEl) continue;
      const [min, max] = row.querySelectorAll('input.minmax');
      const weight = row.querySelector('input.weight')?.value;
      filters.push({
        text: squish([...title.childNodes].filter((n) => n !== typeEl).map((n) => n.textContent).join(' ')),
        type: squish(typeEl.textContent),
        tier: row.querySelector('.poe2tf-control.is-set .poe2tf-label')?.textContent || '',
        min: min?.value || '', max: max?.value || '',
        extra: [...row.querySelectorAll('.multiselect.modified')].map(optionText).concat(weight ? `×${weight}` : []).join(' '),
        off: groupOff || !!row.querySelector('.toggle-btn.off'),
      });
    }
    if (filters.length) snap.groups.push({ title: squish(`${ownText(header?.querySelector('.filter-title'))} ${range}`), filters });
  }
  return snap;
}
