# Разработка

Сборка не нужна: расширение загружается прямо из папки репозитория.


```
node --test tests/*.test.mjs      # тесты
node tools/build-data.mjs         # пересобрать assets/*.json из tools/sources/
python tools/package.py           # dist/tradetier.zip для магазинов
```

## Обновление данных после патча

В `tools/sources/` лежат:

- `tierfill-snapshot.json`: `assets/data-snapshot.json` из [Sknoww/tierfill](https://github.com/Sknoww/tierfill);
- `en-*.json` / `ru-*.json` (`stats`, `filters`, `items`): ответы `/api/trade2/data/<имя>` с `www.pathofexile.com` и `ru.pathofexile.com`, открываются в браузере;
- `en-bases.json`, `ru-bases.json`, `mods.json`, `implicits.json`, `augments.json`: выжимка из `base_items.json`, `Russian/base_items.json`, `mods.json` и `augments.json` из [RePoE](https://repoe-fork.github.io/poe2/). Делается командой `python tools/slim-sources.py <base_items> <Russian/base_items> <mods> <augments> <Russian/mods>`.
- `special-mods.json`: свойства, которые сами на предметах не выпадают (эссенции, сплавы, Древо генезиса, мастерские самоцветы), и виды предметов для них, по страницам poe2db.tw. Ключ — имя свойства в `mods.json` из RePoE. Пополняется вручную с новой лигой, до запуска `slim-sources.py`.

Замените файлы и запустите `build-data.mjs`, затем тесты.

## Выпуск версии

1. Поднимите `version` в `manifest.json`.
2. Прогоните тесты и `python tools/package.py`.
3. `gh release create vX.Y.Z dist/tradetier.zip`. Имя файла должно остаться `tradetier.zip`: на него ведут ссылка в README и `install.ps1`.

## Чтение с картинки

`assets/ocr/`: [tesseract.js](https://github.com/naptha/tesseract.js) 7.0.0 (`tesseract.min.js`, `worker.min.js`), `tesseract-core-simd-lstm.wasm.js` из tesseract.js-core 7.0.0 и `eng`/`rus.traineddata` из [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast). Лицензия Apache 2.0. Файлы взяты без изменений.

`src/ocr/ocr.html` работает в скрытом фрейме расширения, `src/pool/picture.mjs` сопоставляет прочитанные строки с известными свойствами.
