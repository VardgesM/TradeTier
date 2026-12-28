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
- `en-bases.json`, `ru-bases.json`, `mods.json`, `implicits.json`, `augments.json`: выжимка из `base_items.json`, `Russian/base_items.json`, `mods.json` и `augments.json` из [RePoE](https://repoe-fork.github.io/poe2/). Делается командой `python tools/slim-sources.py <base_items> <Russian/base_items> <mods> <augments>`.

Замените файлы и запустите `build-data.mjs`, затем тесты.

## Выпуск версии

1. Поднимите `version` в `manifest.json`.
2. Прогоните тесты и `python tools/package.py`.
3. `gh release create vX.Y.Z dist/tradetier.zip`. Имя файла должно остаться `tradetier.zip`: на него ведут ссылка в README и `install.ps1`.
