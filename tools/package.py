"""Pack the extension into dist/tradetier.zip (runtime files only)."""
import pathlib, zipfile
root = pathlib.Path(__file__).resolve().parent.parent
(root / 'dist').mkdir(exist_ok=True)
with zipfile.ZipFile(root / 'dist/tradetier.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    for p in [root / 'manifest.json', root / 'LICENSE', *sorted(root.glob('_locales/*/messages.json')), *sorted(root.glob('src/**/*.*')), *sorted(root.glob('icons/*.png')), root / 'assets/tiers.json', root / 'assets/pool.json', root / 'assets/filters.json', *sorted(root.glob('assets/ocr/*.*'))]:
        z.write(p, p.relative_to(root).as_posix())
print('dist/tradetier.zip')
