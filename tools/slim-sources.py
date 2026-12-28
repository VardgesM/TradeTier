"""Shrink RePoE downloads to the fields the build needs.
usage: python tools/slim-sources.py <base_items.json> <Russian/base_items.json> <mods.json>"""
import json, pathlib, sys
out = pathlib.Path(__file__).resolve().parent / 'sources'
load = lambda p: json.load(open(p, encoding='utf8'))
def save(name, obj): (out / name).write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
en, ru, mods = map(load, sys.argv[1:4])
keep = ('name', 'item_class', 'domain', 'tags')
save('en-bases.json', {k: {f: v[f] for f in keep} for k, v in en.items()})
save('ru-bases.json', {k: {'name': v['name'], 'item_class': v['item_class']} for k, v in ru.items()})
save('mods.json', [
    {'type': v['type'], 'domain': v['domain'], 'affix': v['generation_type'], 'level': v['required_level'], 'text': v['text'],
     'stats': [s['id'] for s in v['stats']], 'spawn': [[w['tag'], w['weight']] for w in v['spawn_weights']]}
    for v in mods.values()
    if v['generation_type'] in ('prefix', 'suffix') and v['domain'] in ('item', 'misc', 'flask', 'desecrated')
    and v['text'] and any(w['weight'] for w in v['spawn_weights'])])
