# Карта JavaScript Work Tracker

Карта приложения актуальна для 6.92. В этой версии изменились пути модулей хранения и комментарий в database.js. Для повторного анализа из frontend выполните `npm.cmd run --silent audit:js > "$env:TEMP/wt-js.json"` в PowerShell. Команда использует установленный TypeScript и не запускает приложение. В JSON у каждого объявления есть номер строки, число ссылок и список файлов-потребителей.

## Что видно по коду

- 26 классических скриптов, 5 090 строк, 130 направленных связей между файлами. 10 пар с прямыми ссылками в обе стороны.
- 326 объявлений верхнего уровня, из них 255 функций, 53 константы и 18 переменных. 187 имён используются из других файлов. Остальные 139 можно рассматривать для локализации при переносе. Каждый кандидат требует проверки страницы, автономной сборки и тестов.
- Девять переменных используются за пределами своего файла. WT Open и WT SAVE делят `wtFileWasPassed`, `wtFileDirty`, `wtFileInitialized`, `wtFileSavingIntent`. Состояние диалога и анимаций передаётся через `wtSheetSession`, `wtSheetSerial`, `wtMotionReady`. Отчёт и отмена используют `renderedReportKey` и `pendingUndoIds`. Сам объект `tracker` объявлен через const, его содержимое изменяемо.
- Объявлений без статических ссылок не обнаружено. Это не доказывает достижимость всех ветвей. Анализ учитывает прямые идентификаторы в загруженных скриптах, включая тела функций. Он не отслеживает имена в строках, обработчики через DOM, связи через события и зависимости тестов. Скрипт viewport запускается сам. Отсутствие входящих ссылок не повод его удалять.

## Как читать карту

Строки идут в порядке подключения в index.html. В последнем столбце перечислены файлы, имена из которых использует текущий файл. Число потребителей показывает, сколько других файлов ссылаются на него. Префикс js/ и расширение .js опущены.

| Файл | Строк | Потребителей | Использует |
|---|---:|---:|---|
| [domain/config](js/domain/config.js) | 42 | 13 | — |
| [domain/time](js/domain/time.js) | 141 | 10 | domain/config |
| [domain/entries](js/domain/entries.js) | 87 | 9 | domain/config, domain/time |
| [domain/periods](js/domain/periods.js) | 57 | 2 | domain/entries, domain/time |
| [domain/tiers](js/domain/tiers.js) | 102 | 4 | domain/config |
| [state](js/state.js) | 27 | 16 | domain/config |
| [shortcuts](js/shortcuts.js) | 131 | 1 | interface, state, storage/backup |
| [calculations](js/calculations.js) | 188 | 7 | domain/config, domain/entries, domain/time, state |
| [storage/backup](js/storage/backup.js) | 220 | 6 | domain/config, domain/entries, domain/tiers, domain/time, state |
| [storage/database](js/storage/database.js) | 212 | 4 | state |
| [storage/store](js/storage/store.js) | 162 | 5 | domain/config, state, storage/backup, storage/database |
| [values](js/values.js) | 110 | 10 | — |
| [viewport](js/viewport.js) | 57 | 0 | — |
| [interface](js/interface.js) | 529 | 7 | app, calculations, navigation, settings, state, values |
| [navigation](js/navigation.js) | 384 | 4 | interface, periods, settings, state, values |
| [earnings](js/earnings.js) | 146 | 4 | calculations, domain/config, domain/entries, domain/periods, domain/tiers, state, values |
| [entry-editor](js/entry-editor.js) | 71 | 1 | calculations, domain/config, domain/entries, domain/time, state |
| [swipes](js/swipes.js) | 229 | 1 | journal, periods, values |
| [journal-view](js/journal-view.js) | 128 | 3 | domain/time, history-summaries, state, values |
| [history-summaries](js/history-summaries.js) | 74 | 2 | journal-view |
| [summary](js/summary.js) | 32 | 2 | calculations, domain/config, state |
| [journal](js/journal.js) | 886 | 5 | app, calculations, domain/config, domain/entries, domain/time, earnings, entry-editor, interface, journal-view, navigation, periods, settings, state, storage/backup, storage/database, storage/store, summary, values |
| [periods](js/periods.js) | 256 | 3 | app, calculations, domain/entries, domain/periods, domain/tiers, domain/time, earnings, history-summaries, interface, journal-view, journal, navigation, state, storage/store, summary, values |
| [settings](js/settings.js) | 247 | 5 | app, calculations, domain/config, domain/entries, domain/time, earnings, interface, journal, state, storage/backup, storage/database, storage/store, values |
| [import](js/import.js) | 87 | 1 | app, interface, journal, settings, state, storage/backup, storage/store, values |
| [app](js/app.js) | 485 | 5 | domain/config, domain/entries, domain/tiers, domain/time, earnings, import, interface, journal, navigation, settings, shortcuts, state, storage/backup, storage/database, storage/store, swipes, values |

## Границы и последовательность переноса

1. **Тесты разделены в 6.91.** Правила и хранилище без DOM проверяет tests/domain.test.mjs, стили — tests/css.test.mjs. Браузерные проверки описаны ниже.
2. **Хранение собрано в js/storage в 6.92.** Порядок загрузки и зависимости сохранены. Подробности ниже.
3. **Два файла списка.** journal-view вызывает наблюдатели history-summaries. Обратная ссылка нужна только для HISTORY_BATCH_SIZE. Передать размер пакета в наблюдатель при подключении или оставить оба механизма в одном модуле, если их всегда меняют вместе. Не переносить размер пакета в финансовые правила.
4. **Девять взаимосвязанных файлов.** app, interface, navigation, swipes, journal, periods, settings, import и shortcuts достижимы друг из друга по цепочкам ссылок. Ссылки внутри обработчиков могут разрешаться после загрузки. Цикл сам по себе не означает ошибку запуска.
   - Вынести подготовку нажатий из app. Это уберёт единственную обратную ссылку interface → app через wtPrepareButtons. Сохранить подготовку динамически вставленных кнопок.
   - Собрать обработчики редактора рядом с mountEntryEditor. Сейчас periods запрашивает его и updateMonthFilterOptions у journal, а journal обращается к refreshPeriodMetrics и wtFindActiveEntryEditor в periods.
   - Перенести отмену удаления вместе с pendingUndoIds из app и journal в модуль корзины. Оставить тип цели удаления отдельной задачей с регрессионным тестом.
   - Переносить функции настройки формы к форме. Координацию renderAll оставить на уровне приложения. Разделить команды экспорта и показ меню действий, чтобы interface не зависел от settings ради двух кнопок.
   - Оставить переключение экранов владельцу навигации. Передавать сведения об активном отчёте при рендере вместо чтения REPORTS из periods. Отделить состояние диалога от кода перехода в настройки.
5. **Только затем сокращать.** Небольшие модули с одной задачей оставить. Считать отдельно изменения производственного JS, инструментов и тестов. Не ставить план по строкам и не вводить универсальную шину событий ради уменьшения числа ссылок.

## Повторы и несовпадающее поведение

| Где | Общая часть | Что нельзя потерять |
|---|---|---|
| swipes.js 48, 111, 168, 207 | Координаты, ограничение смещения, кадр отрисовки | Разные условия выбора оси и блокировки клика. Журнал удаляет с отменой, период запрашивает подтверждение |
| journal.js 549 и periods.js 52 | Подключение редактора, expandedEntries, aria-expanded | Сброс конфликта даты и обновление отчёта в журнале, пакетная загрузка в периодах |
| journal.js 645, 736, 748 и app.js 333 | Числа и шаги счётчиков | Ручной ввод округляет, меняет флаги и показывает ошибку. Кнопки пропускают неизменившиеся значения. Черновик формы не записывается сразу |
| backup.js 151 и domain/tiers.js 6–22 | Проверка возрастающего ряда | Импорт принимает четыре или пять чисел. Отображение достраивает прежний формат и допускает преобразование типов |
| backup.js 80 и domain/entries.js 31 | Число смен на заказ | hasOrderShifts участвует в миграции. Не удалять его из JSON по результатам поиска ссылок |
| settings.js 22, 62 и journal.js 327 | Создание новой записи | Заполнение месяца и демо различаются временем создания. Повторное использование выходного сохраняет ID и старые условия оплаты, вопрос ставки требует отдельного решения |
| shortcuts.js 86, 108 | Два способа передачи большого JSON через буфер | Резервный путь нужен до проверки локального HTML и реального WT SAVE на iPhone. Не удалять как дубликат |

Исторические комментарии с номерами версий есть в app.js, interface.js, journal.js и navigation.js. При переносе оставить объяснение ограничений жестов и фокуса, историю изменений хранить в Git.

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
| gestures.test.mjs | Нажатия, свайпы, отмена и переходы между разделами |
| dialogs.test.mjs | Окна, уведомления, корзина и отмена удаления |
| layout.test.mjs | Паритет страницы и шаблона, размеры, темы и крупный текст |
| viewport.test.mjs | Экранная клавиатура, поворот, безопасные зоны и нижняя панель |
| contrast.test.mjs | Контраст текста, элементов управления и цветных карточек |
| accessibility.test.mjs | Имена, фокус, клавиатура и порядок чтения |

Каждый браузерный файл через `tests/helpers/webkit.mjs` запускает один WebKit и закрывает его после тестов. Каждый вызов `openApp(t)` создаёт отдельную страницу с собственным контекстом. По умолчанию открывается сайт. Параметр `fallback` отключает IndexedDB, а `standalone` открывает автономный HTML из временного каталога без сети. Параметр `seed` задаёт данные WT Open. Образец с ночной сменой и корзиной находится в `tests/fixtures/backup.mjs`. После теста проверяются ошибки страницы и удаляются временные файлы.

## Контроль поведения

В tests/domain.test.mjs добавлены проверки старых порогов, черновика отключённых заказов, объединения явных ревизий с корзиной и двух последовательных правок при неудаче первой записи. Эти проверки не закрепляют дефекты из аудита 6.89 как желаемое поведение.

Перед каждым переносом сверять порядок скриптов, проверку типов и состав тестов. После переноса проверить веб-страницу и автономный шаблон, импорт и экспорт, состояние редактора, отмену и повторное открытие. Исправления рисков удаления, импорта без updatedAt, конфликтов смен и черновиков нескольких вкладок выпускать отдельно от механического переноса.
