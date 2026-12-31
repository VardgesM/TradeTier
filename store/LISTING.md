# Публикация в Chrome Web Store

Панель разработчика: https://chrome.google.com/webstore/devconsole

Тексты в блоках копируются в поля как есть.

## 1. Загрузка

«Добавить новый продукт» → `dist/tradetier.zip`. Название и краткое описание берутся из архива на двух языках.

## 2. Описание продукта (Store listing)

- **Категория:** Tools (Инструменты)
- **Значок:** `store/icon-128.png`
- **Малая рекламная плитка:** `store/tile-440x280.png`
- **Официальный или домашний адрес:** https://github.com/VardgesM/TradeTier
- **Поддержка:** https://github.com/VardgesM/TradeTier/issues

### English (скриншоты из `store/en/`)

```
TradeTier makes searching for gear on the Path of Exile 2 trade site faster. Pick a mod tier and the right number goes into the filter.

TIERS INSTEAD OF NUMBERS
• Choose T1, T2, T3 next to any affix filter. For "adds # to #" mods the average is worked out for you.
• Inclusive mode misses nothing. Strict mode drops lucky rolls of weaker tiers.
• For single-range mods, such as those on jewels, choose a roll percentage.

ONLY WHAT THE BASE CAN ROLL
• Choose a base or an item type and see its possible prefixes and suffixes, with tiers and required item levels.
• Regular, fractured, desecrated and crafted affixes, implicits, corruption enchantments, runes.
• One click adds an affix to the search, another removes it.

AN ITEM FROM THE GAME
• Copy an item in the game and paste it, or paste its screenshot: the affixes, tiers and values are read for you. Pictures are read on your computer. Check the numbers, as reading can make mistakes.
• Works with tablets too.

BOOKMARKS AND HISTORY
• Save a search in one click. Hover over a bookmark to see its affixes, tiers and values.
• Folders, drag and drop, export and import, and your last 50 searches.

RESULTS AT A GLANCE
• Badges show the tier of each searched mod and how good the roll is.

HOTKEYS
Alt+B panel, Alt+X affixes, Alt+S save, Alt+Q item search, Alt+A add a stat.

GOOD TO KNOW
• Works on the English and Russian versions of the site. Other languages are not supported yet.
• The extension only fills in the filters. You press Search yourself.
• No data is collected. Bookmarks stay in your browser.
• Free and open source: https://github.com/VardgesM/TradeTier

Based on TierFill by Sknoww (MIT). This is a fan project, not affiliated with or endorsed by Grinding Gear Games.
```

### Русский (скриншоты из `store/ru/`)

```
TradeTier ускоряет поиск вещей на торговом сайте Path of Exile 2. Выбираете тир свойства, и нужное число само встаёт в фильтр.

ТИРЫ ВМЕСТО ЧИСЕЛ
• Выбирайте Т1, Т2, Т3 рядом с фильтром аффикса. Для свойств «от # до #» среднее считается само.
• Мягкий режим ничего не упустит. Строгий убирает удачные роллы более слабых тиров.
• У свойств с одним диапазоном, например на самоцветах, выбирается процент ролла.

ТОЛЬКО ТО, ЧТО БЫВАЕТ НА БАЗЕ
• Выберите базу или тип предмета и увидите возможные префиксы и суффиксы с тирами и нужным уровнем предмета.
• Обычные, расколотые, очернённые и мастерские аффиксы, собственные свойства, зачарования от осквернения, руны.
• Клик добавляет аффикс в поиск, повторный убирает.

ПРЕДМЕТ ИЗ ИГРЫ
• Скопируйте предмет в игре и вставьте его или вставьте его снимок: аффиксы, тиры и числа прочитаются сами. Картинки читаются на вашем компьютере. Проверьте числа: при чтении бывают ошибки.
• Работает и с плитками.

ЗАКЛАДКИ И ИСТОРИЯ
• Сохраняйте поиск в один клик. Наведите на закладку, чтобы увидеть аффиксы, тиры и числа.
• Папки, перетаскивание, экспорт и импорт, последние 50 поисков.

ПОНЯТНЫЕ РЕЗУЛЬТАТЫ
• Метки показывают тир каждого искомого свойства и качество ролла.

ГОРЯЧИЕ КЛАВИШИ
Alt+B панель, Alt+X аффиксы, Alt+S сохранить, Alt+Q поиск предмета, Alt+A добавить свойство.

ПОЛЕЗНО ЗНАТЬ
• Работает на русской и английской версиях сайта. Другие языки пока не поддерживаются.
• Расширение только заполняет фильтры. Поиск запускаете вы.
• Данные не собираются. Закладки остаются в вашем браузере.
• Бесплатно, код открыт: https://github.com/VardgesM/TradeTier

Основано на TierFill от Sknoww (MIT). Это фанатский проект, не связанный с Grinding Gear Games и не одобренный ею.
```

## 3. Конфиденциальность (Privacy)

**Single purpose**

```
Helps players search for items on the official Path of Exile 2 trade site: it fills search filters by mod tier, lists the affixes a base can roll, shows mod tiers on results, and bookmarks searches.
```

**Обоснование `storage`**

```
Saves the user's bookmarks, folders, last 50 searches and panel state locally in the browser. Nothing is sent anywhere.
```

**Обоснование доступа к сайтам (host permission)**

```
The extension works only on the official Path of Exile trade site. It needs access to pathofexile2.com and to the /trade2 pages of www.pathofexile.com and ru.pathofexile.com to read the search filters and results on the page, add tier controls and badges, and fill in the filters the user picks. On pathofexile2.com the script is declared for the whole site because it is a single-page application: the user can reach the trade page without a page load. Outside the trade pages it does nothing.
```

**Удалённый код (remote code):** No, I am not using remote code.

**Сбор данных:** не отмечать ни одного типа данных: расширение ничего не отправляет. Отметить три подтверждения внизу.

**Политика конфиденциальности:** https://github.com/VardgesM/TradeTier/blob/main/PRIVACY.md

## 4. Распространение (Distribution)

Бесплатно, Public, все регионы.

## 5. Инструкции для проверки (Test instructions, до 500 символов)

```
No account is needed for the main features.
1. Open https://pathofexile2.com/trade/search/poe2/Standard
2. Press Alt+X: the "Affixes" tab opens on the left.
3. Type "Gold Ring" in the first field and pick it to see the affixes this base can roll.
4. Expand "T1-8" next to "# to maximum Life" and click T1: the filter is added with its value.
5. Press Alt+S to bookmark the search, then hover over the bookmark to see its filters.
Running the search may require signing in to the site.
```
