"""Shrink RePoE downloads to the fields the build needs.
usage: python tools/slim-sources.py <base_items.json> <Russian/base_items.json> <mods.json> <augments.json> <Russian/mods.json>"""
import json, pathlib, sys
out = pathlib.Path(__file__).resolve().parent / 'sources'
load = lambda p: json.load(open(p, encoding='utf8'))
def save(name, obj): (out / name).write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
en, ru, mods, augments, ru_mods = map(load, sys.argv[1:6])
# some mods are worded differently in the game and on the trade site, so their Russian texts are needed too
russian = lambda k, v: {'ru': ru_mods[k]['text']} if ru_mods.get(k, {}).get('text') else {}
# mods that never spawn by themselves → item classes: from essences, alloys and jewel crafts (by the item pages of poe2db.tw)
special = json.loads((out / 'special-mods.json').read_text(encoding='utf8'))
keep = ('name', 'item_class', 'domain', 'tags', 'implicits')
save('en-bases.json', {k: {f: v[f] for f in keep} for k, v in en.items()})
save('ru-bases.json', {k: {'name': v['name'], 'item_class': v['item_class']} for k, v in ru.items()})
line = lambda v: {'level': v['required_level'], 'text': v['text'], 'stats': [s['id'] for s in v['stats']]}
used = {i for v in en.values() for i in v['implicits'] or []}
save('implicits.json', {k: line(v) | russian(k, v) for k, v in mods.items() if k in used and v['text']})
save('augments.json', {k: {'level': v.get('required_level'), 'categories': {c: {f: ([s['id'] for s in x[f]] if 'stats' in f else x[f]) for f in ('stat_text', 'stats', 'bonded_stat_text', 'bonded_stats') if x.get(f)} for c, x in v['categories'].items()}} for k, v in augments.items()})
save('mods.json', [
    {'type': v['type'], 'domain': v['domain'], 'affix': v['generation_type'], 'level': v['required_level'], 'text': v['text'],
     'stats': [s['id'] for s in v['stats']], 'spawn': [[w['tag'], w['weight']] for w in v['spawn_weights']]} | russian(k, v) | ({'classes': special[k]} if k in special else {})
    for k, v in mods.items()
    if v['generation_type'] in ('prefix', 'suffix', 'corrupted') and v['domain'] in ('item', 'misc', 'flask', 'desecrated', 'tablet')
    and v['text'] and (k in special or any(w['weight'] for w in v['spawn_weights']))])
