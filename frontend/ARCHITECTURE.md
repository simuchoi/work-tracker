# Карта JavaScript Work Tracker

Карта приложения актуальна для 6.100. Файлы журнала собраны в js/journal/. Для повторного анализа из frontend выполните `npm.cmd run --silent audit:js > "$env:TEMP/wt-js.json"` в PowerShell. Команда использует установленный TypeScript и не запускает приложение. В JSON у каждого объявления есть номер строки, число ссылок и список файлов-потребителей.

## Что видно по коду

- 38 классических скриптов, 5 194 строки, 225 направленных связей между файлами. 9 пар с прямыми ссылками в обе стороны.
- 344 объявления верхнего уровня, из них 271 функция, 57 констант и 16 переменных. 191 имя используется из других файлов. Остальные 153 можно рассматривать для локализации при переносе. Каждый кандидат требует проверки страницы, автономной сборки и тестов.
- Восемь переменных используются за пределами своего файла. WT Open и WT SAVE делят `wtFileWasPassed`, `wtFileDirty`, `wtFileInitialized`, `wtFileSavingIntent`. Состояние диалога и анимаций передаётся через `wtSheetSession`, `wtSheetSerial`, `wtMotionReady`. Отчёт использует `renderedReportKey`. Набор активных отмен undoSlots хранится в journal/undo.js. Сам объект `tracker` объявлен через const, его содержимое изменяемо.
- Объявлений без статических ссылок не обнаружено. Это не доказывает достижимость всех ветвей. Анализ учитывает прямые идентификаторы в загруженных скриптах, включая тела функций. Он не отслеживает имена в строках, обработчики через DOM, связи через события и зависимости тестов. Скрипт viewport запускается сам. Отсутствие входящих ссылок не повод его удалять.

## Как читать карту

Строки идут в порядке подключения в index.html. В последнем столбце перечислены файлы, имена из которых использует текущий файл. Число потребителей показывает, сколько других файлов ссылаются на него. Префикс js/ и расширение .js опущены.

| Файл | Строк | Потребителей | Использует |
|---|---:|---:|---|
| [domain/config](js/domain/config.js) | 42 | 17 | — |
| [domain/time](js/domain/time.js) | 141 | 13 | domain/config |
| [domain/entries](js/domain/entries.js) | 87 | 12 | domain/config, domain/time |
| [domain/periods](js/domain/periods.js) | 57 | 2 | domain/entries, domain/time |
| [domain/tiers](js/domain/tiers.js) | 102 | 4 | domain/config |
| [state](js/state.js) | 27 | 23 | domain/config |
| [shortcuts](js/shortcuts.js) | 131 | 1 | state, storage/backup, ui/dialogs, ui/messages |
| [calculations](js/calculations.js) | 188 | 10 | domain/config, domain/entries, domain/time, state |
| [storage/backup](js/storage/backup.js) | 220 | 7 | domain/config, domain/entries, domain/tiers, domain/time, state |
| [storage/database](js/storage/database.js) | 212 | 4 | state |
| [storage/store](js/storage/store.js) | 162 | 11 | domain/config, state, storage/backup, storage/database |
| [values](js/values.js) | 110 | 20 | — |
| [viewport](js/viewport.js) | 57 | 0 | — |
| [ui/press](js/ui/press.js) | 85 | 5 | values |
| [ui/disclosure](js/ui/disclosure.js) | 170 | 6 | values |
| [ui/messages](js/ui/messages.js) | 65 | 7 | ui/sheets, values |
| [ui/sheets](js/ui/sheets.js) | 166 | 8 | ui/messages, ui/press, values |
| [ui/dialogs](js/ui/dialogs.js) | 78 | 8 | calculations, export, navigation/tabs, ui/messages, ui/sheets, values |
| [navigation/tabs](js/navigation/tabs.js) | 140 | 7 | journal/undo, periods, settings/view, state, ui/sheets, values |
| [earnings](js/earnings.js) | 146 | 7 | calculations, domain/config, domain/entries, domain/periods, domain/tiers, state, values |
| [journal/editor-markup](js/journal/editor-markup.js) | 71 | 1 | calculations, domain/config, domain/entries, domain/time, state |
| [navigation/sections](js/navigation/sections.js) | 215 | 1 | navigation/tabs, settings/view, state, ui/sheets, values |
| [navigation/cards](js/navigation/cards.js) | 117 | 1 | journal/render, journal/trash, periods, values |
| [navigation/input](js/navigation/input.js) | 67 | 1 | navigation/cards, navigation/sections |
| [journal/history](js/journal/history.js) | 205 | 2 | domain/time, state, values |
| [summary](js/summary.js) | 32 | 2 | calculations, domain/config, state |
| [journal/form](js/journal/form.js) | 366 | 3 | app, calculations, domain/config, domain/entries, domain/time, earnings, journal/render, settings/view, state, storage/backup, storage/database, storage/store, ui/dialogs, ui/disclosure, ui/press, values |
| [journal/editor](js/journal/editor.js) | 272 | 2 | calculations, domain/config, domain/time, earnings, journal/editor-markup, journal/render, navigation/tabs, periods, state, storage/store, ui/dialogs, ui/disclosure, ui/press, ui/sheets, values |
| [journal/render](js/journal/render.js) | 227 | 8 | calculations, domain/entries, domain/time, earnings, journal/editor, journal/history, journal/undo, navigation/tabs, state, summary, ui/disclosure, values |
| [journal/undo](js/journal/undo.js) | 157 | 5 | app, domain/config, journal/render, navigation/tabs, periods, state, storage/store, ui/messages, values |
| [journal/trash](js/journal/trash.js) | 125 | 2 | app, calculations, domain/entries, domain/time, journal/render, journal/undo, state, storage/store, ui/dialogs, ui/messages, ui/sheets |
| [periods](js/periods.js) | 256 | 4 | app, calculations, domain/entries, domain/periods, domain/tiers, domain/time, earnings, journal/editor, journal/history, journal/undo, state, storage/store, summary, ui/dialogs, ui/disclosure, ui/press, values |
| [export](js/export.js) | 53 | 4 | calculations, domain/time, settings/view, state, storage/backup, storage/store |
| [settings/view](js/settings/view.js) | 109 | 7 | domain/config, domain/entries, earnings, state, storage/database, storage/store, values |
| [settings/actions](js/settings/actions.js) | 140 | 2 | app, domain/config, domain/entries, domain/time, export, journal/render, journal/trash, state, storage/backup, storage/store, ui/dialogs, ui/messages, ui/sheets, values |
| [settings/controls](js/settings/controls.js) | 144 | 1 | domain/config, domain/entries, domain/tiers, earnings, journal/form, journal/render, navigation/tabs, settings/actions, settings/view, state, storage/store, ui/disclosure, values |
| [import](js/import.js) | 85 | 1 | app, export, journal/form, journal/undo, settings/view, state, storage/backup, storage/store, ui/dialogs, ui/sheets, values |
| [app](js/app.js) | 167 | 6 | domain/config, earnings, export, import, journal/form, journal/render, navigation/input, navigation/tabs, settings/actions, settings/controls, settings/view, shortcuts, state, storage/backup, storage/database, storage/store, ui/dialogs, ui/disclosure, ui/messages, ui/press, values |

## Границы и последовательность переноса

1. **Тесты разделены в 6.91.** Правила и хранилище без DOM проверяет tests/domain.test.mjs, стили — tests/css.test.mjs. Браузерные проверки описаны ниже.
2. **Хранение собрано в js/storage в 6.92.** Порядок загрузки и зависимости сохранены. Подробности ниже.
3. **Журнал разделён в 6.93.** В js/journal/history.js объединены загрузка истории и наблюдение за дальними карточками. Теперь они используют общую константу размера пакета внутри файла. Подробности ниже.
4. **Остаётся группа из 16 взаимосвязанных файлов.** app, ui/dialogs, четыре части navigation (tabs, sections, cards, input), пять частей журнала (form, editor, render, trash, undo), periods, settings/actions, settings/controls, import и shortcuts достижимы друг из друга по цепочкам ссылок. Ссылки внутри обработчиков могут разрешаться после загрузки. Цикл сам по себе не означает ошибку запуска.
   - Сохранить общий редактор журнала и отчётов. Перед изменениями проверить связь mountEntryEditor и refreshPeriodMetrics. У отдельной записи есть data-entry-id. У группы смен есть дата и класс wt-day-group. Идентификаторы из JSON нельзя интерпретировать как команды удаления группы.
   - Координацию renderAll оставить на уровне приложения. В 6.98 команды экспорта вынесены в export.js. Меню действий использует их напрямую.
   - Оставить переключение экранов владельцу навигации. Передавать сведения об активном отчёте при рендере вместо чтения REPORTS из periods. Отделить состояние диалога от кода перехода в настройки.
5. **Только затем сокращать.** Небольшие модули с одной задачей оставить. Считать отдельно изменения производственного JS, инструментов и тестов. Не ставить план по строкам и не вводить универсальную шину событий ради уменьшения числа ссылок.

## Запуск и настройки

В app.js init выбирает данные WT Open или браузерное хранилище. После чтения данных приложение запоминает сохранённое состояние и фиксирует ставки старых записей. Затем bindEvents подключает обработчики, renderAll строит журнал. Анимации включаются после обслуживания корзины.

- В settings/view.js находятся тема, вывод настроек, уведомление о резервной копии и предложение установки приложения.
- В settings/controls.js находятся изменения параметров и порогов. Проверки самих значений остаются в domain.
- В settings/actions.js находятся заполнение месяца, примеры, очистка и переход в корзину.
- В app.js функция bindFileActions подключает кнопки к export.js, import.js и shortcuts.js.

## Навигация и жесты

- navigation/input.js подписывается на события указателя и касания. Второй палец, потеря фокуса и смена ширины прерывают жест. Ввод с сенсорного экрана обрабатывается через touch, чтобы не учитывать его второй раз через pointer.
- navigation/cards.js отслеживает сдвиг карточки влево, ограничивает его третью ширины и возвращает карточку. Журнал и все периоды используют общий свайп влево для удаления в корзину и повторный свайп для отмены. Настройка undoSeconds задаёт время до исчезновения карточки, ноль отключает отсчёт.
- navigation/sections.js отвечает за перетаскивание разделов. После выбора соседа разворот жеста позволяет вернуться к началу. В navigation/tabs.js общий индикатор разделов, периодов, темы и редкости следует за пальцем. Выбор применяется при отпускании. Там же находятся переключение вкладок, фокус, прокрутка и показ отчёта.

## Где менять интерфейс

- В ui/sheets.js находятся создание подложки, блокировка фона, жесты, фокус и закрытие. Для нового окна используйте createSheetOverlay и wtPresentSheet. Корзина и импорт сами заполняют содержимое.
- В ui/dialogs.js собраны подтверждение, модальное сообщение и меню действий. В ui/messages.js находятся короткие уведомления и таймеры, включая отмену удаления. Таймеры приостанавливаются на время всей цепочки диалогов.
- ui/disclosure.js управляет раскрытием блоков и прерыванием анимаций. ui/press.js отвечает за состояние нажатия и подготовку динамических кнопок. Оба файла зависят только от values.
- Касания поля описания и смену даты в полночь обрабатывает journal/form.js.

## Где менять журнал

| Файл | Задача |
|---|---|
| [form.js](js/journal/form.js) | Поля новой записи, выбор даты, счётчики, добавление и обратная связь. Подключение через bindEntryForm в app.js |
| [editor-markup.js](js/journal/editor-markup.js) | Разметка общего редактора для журнала и отчётов |
| [editor.js](js/journal/editor.js) | Подключение редактора, проверка конфликтов, сохранение изменений, сохранение позиции поля |
| [render.js](js/journal/render.js) | Выбранная дата, фильтр месяца, карточки дня, обновление журнала и главного экрана |
| [history.js](js/journal/history.js) | Пакетная загрузка, наблюдение за карточками и обновление изменённых дней. Используется и в отчётах |
| [undo.js](js/journal/undo.js) | Отмена для каждой карточки журнала и периода. prepareUndoCard сохраняет заголовок, цвет и высоту. Таймеры приостанавливаются через ui/messages.js |
| [trash.js](js/journal/trash.js) | Корзина и восстановление. deleteJournalEntry принимает идентификатор записи, deleteJournalDay — дату группы. Жесты находятся в navigation/cards.js |

В 6.92 журнал занимал четыре файла (journal, entry-editor, journal-view, history-summaries). При сравнении с 6.93 можно считать их и новый каталог одной вершиной графа, отбросить внутренние связи и посчитать уникальные направленные пары во всём приложении. Тогда получится 116 → 114. При подсчёте каждого файла отдельно число пар выросло со 130 до 158. Оба показателя описывают структуру исходников, скорость работы они не измеряют.

## Повторы и несовпадающее поведение

| Где | Общая часть | Что нельзя потерять |
|---|---|---|
| journal/render.js (renderDay) и periods.js (wtBindPeriodEntryControls) | Подключение редактора, expandedEntries, aria-expanded | Сброс конфликта даты и обновление отчёта в журнале, пакетная загрузка в периодах |
| journal/editor.js и journal/form.js | Числа и шаги счётчиков | Ручной ввод округляет, меняет флаги и показывает ошибку. Кнопки пропускают неизменившиеся значения. Черновик формы не записывается сразу |
| backup.js 151 и domain/tiers.js 6–22 | Проверка возрастающего ряда | Импорт принимает четыре или пять чисел. Отображение достраивает прежний формат и допускает преобразование типов |
| backup.js 80 и domain/entries.js 31 | Число смен на заказ | hasOrderShifts участвует в миграции. Не удалять его из JSON по результатам поиска ссылок |
| settings/actions.js и journal/form.js (createAndSaveEntry) | Создание новой записи | Заполнение месяца и демо различаются временем создания. Повторное использование выходного сохраняет ID и старые условия оплаты, вопрос ставки требует отдельного решения |
| shortcuts.js 86, 108 | Два способа передачи большого JSON через буфер | Резервный путь нужен до проверки локального HTML и реального WT SAVE на iPhone. Не удалять как дубликат |


## Где менять хранение данных

- [backup.js](js/storage/backup.js) формирует снимок JSON, проверяет входные данные, мигрирует записи и выбирает изменения для объединения.
- [database.js](js/storage/database.js) читает и записывает IndexedDB и localStorage. Зеркало для восстановления и запасной журнал используют разные ключи. При WT Open запись в веб-журнал пропускается.
- [store.js](js/storage/store.js) ставит записи в очередь, хранит подтверждённое состояние, откатывает неудачные изменения и сообщает интерфейсу о результате. Правки и импорт должны проходить через этот модуль.
- [import.js](js/import.js) отвечает за предпросмотр и подтверждение. [shortcuts.js](js/shortcuts.js) управляет черновиком открытого файла, статусом и передачей в WT SAVE. У обоих есть зависимости от интерфейса, поэтому они остаются вне каталога хранения.

Все файлы js/storage входят в строгую проверку типов. В tests/domain.test.mjs подменяется только адаптер базы. В tests/shortcuts.test.mjs сайт и шаблон специально открываются на одном источнике, чтобы проверить изоляцию черновика от журнала и зеркала для IndexedDB и localStorage.

## Как проверить один раздел

Из frontend запускайте, например, `node --test tests/shortcuts.test.mjs`. Перед выпуском выполните `npm.cmd test`. Эта команда также проверяет типы и актуальность сборки и запускает до двух файлов одновременно.

| В tests/ | Что проверяет |
|---|---|
| storage.test.mjs | Хранилище, ошибки записи, импорт, экспорт и восстановление |
| shortcuts.test.mjs | WT Open, черновики, WT SAVE и буфер обмена |
| history.test.mjs | Загрузка журнала и отчётов, положение редактора, повторное использование строк |
| editor.test.mjs | Редакторы, счётчики, переключатели и раскрытие полей |
| buttons.test.mjs | Касания, удержание, клавиатура, действия кнопок, экспорт и счётчик корзины. Отдельный запуск через `npm.cmd run test:buttons` |
| gestures.test.mjs | Нажатия на карточки, свайпы, отмена и переходы между разделами |
| dialogs.test.mjs | Окна, уведомления, корзина и отмена удаления |
| layout.test.mjs | Паритет страницы и шаблона, размеры, темы и крупный текст |
| viewport.test.mjs | Экранная клавиатура, поворот, безопасные зоны и нижняя панель |
| contrast.test.mjs | Контраст текста, элементов управления и цветных карточек |
| accessibility.test.mjs | Имена, фокус, клавиатура и порядок чтения |

Каждый браузерный файл через `tests/helpers/webkit.mjs` запускает один WebKit и закрывает его после тестов. Каждый вызов `openApp(t)` создаёт отдельную страницу с собственным контекстом. По умолчанию открывается сайт. Параметр `fallback` отключает IndexedDB, а `standalone` открывает автономный HTML из временного каталога без сети. Параметр `seed` задаёт данные WT Open. Образец с ночной сменой и корзиной находится в `tests/fixtures/backup.mjs`. После теста проверяются ошибки страницы и удаляются временные файлы.

## Контроль поведения

В tests/domain.test.mjs добавлены проверки старых порогов, черновика отключённых заказов, объединения явных ревизий с корзиной и двух последовательных правок при неудаче первой записи. Эти проверки не закрепляют дефекты из аудита 6.89 как желаемое поведение.

Перед каждым переносом сверять порядок скриптов, проверку типов и состав тестов. После переноса проверить веб-страницу и автономный шаблон, импорт и экспорт, состояние редактора, отмену и повторное открытие. Исправления рисков удаления, импорта без updatedAt, конфликтов смен и черновиков нескольких вкладок выпускать отдельно от механического переноса.
