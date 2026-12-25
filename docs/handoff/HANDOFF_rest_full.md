# REST-FULL: полноэкранный отсчёт отдыха

> Состояние 26.12: код изучен на `8d2b9ae5` (1.27.304), проект готов, **кода нет**: сессию остановил хук бюджета контекста.
> Решения Gio: память `project-2026-12-25-rest-fullscreen-grilling.md`. Не переспрашивать.
> Файл удалить в том же PR, где влита карточка.

## Файлы

- `js/shared/rest-full-math.js`, без DOM: `TICKS=60`, `fmtRest(secs)` «1:05», `restPhase(secs)` rest/last(≤10)/over, `litTicks(secs,max)=ceil(доля*60)`, `ranOut(secs,end,now)`.
- `js/shared/rest-full.js`, ленивый: `open(now)`, `tick(secs,max,starting)`, `overrun(end)`, `close()`.
- `css/rest-full.css`: через `ensureCss('css/rest-full.css')` ДО вставки узла.
- `css/base.css`: токен `--fs-rest: 72px` после `--fs-6`; блок `:root[data-theme='light'] .rest-full` рядом с таким же для `.island` (~586): тёмные `--c-bg #050507`, `--c-secondary #8b5cf6`, `--c-amber #ffb300`, `--c-red #ff4d88`, `--c-text-1 #ffffff`, `--c-text-2 #a1a1aa`.
- `js/flags.js`: оба флага false + в `LAB_FLAGS` после `rest-skip-undo`. `js/locale.lab.js`: ключи `lab.<флаг>` и `_sub` в en/ru/el (греческий живёт там же, `locale.el.js` не нужен; `locale.store.js` на потолке).
- Короткие подписи («Пропустить», «Закрыть», «Свернуть») — через `tri(ru, en, el)` из `locale.store.js`; «+15» aria: `t('island.add_rest_15')`.

## Правки `dynamic-island.js`

- Клик по острову (обработчик `_island 'click'`, после проверки `_isLongPress`): `_timerActive && flag('rest-fullscreen')` → `_openFull()` вместо `toggleExpand()`. `_openFull` = `import('./rest-full.js')`; при ошибке загрузки — прежний `toggleExpand()`.
- `setRestProgress`, в конце: `_timerEnd = starting ? Date.now()+secs*1000 : _timerEnd+(max-_timerMax)*1000` (до присвоения `_timerMax`), затем `_full?.tick(secs, max, starting)`; при `starting` и обоих флагах — `_openFull()`.
- `stopTimer`, первой строкой, пока `_timerActive` ещё true: `ranOut` → `_full.overrun(min(_timerEnd, now))`, иначе `_full.close()`.
- `hide()` и `showFinishReady()` — всегда `_full?.close()`.

## Ловушки

1. **Последний тик не всегда 0.** `_alarm` (`_end`+250 мс) обгоняет интервал и зовёт `_finish()` без тика «0»: судить по `_timerSecs <= 0` нельзя. `ranOut = secs <= 0 || now >= end - 1000`. Секунда запаса нужна UNDO-2: возвращённый отдых стартует с дробной секунды.
2. **«Пропустить» на экране:** сперва `close()`, потом `RestTimer.tapSkip()`, иначе пропуск в последнюю секунду покажет перебор.
3. **Новый подход при открытом экране:** `RestTimer.start` зовёт `stop()` → `stopTimer()`, и только потом первый тик. Прямой `close()` в `stopTimer` закроет экран перед новым отсчётом. Нужно отложить закрытие (`queueMicrotask`, отмена при `starting`): `start` синхронный. Снятая галочка, сброс и финал закрывают экран.
4. `open()` асинхронный: после `ensureCss` перепроверить, что отдых ещё идёт и экран не открыт.
5. **«Назад»:** `Nav.registerOverlay({id, el, close})` / `unregisterOverlay(id)`; одна запись history, Escape ведёт shell. `.modal-overlay` не использовать: там blur.
6. **Свайп:** `touch-action: none` на хосте; `setPointerCapture` только после порога 8px, иначе тап по кольцу теряет click; click после протяжки гасить в capture. Порог — `SWIPE_CLOSE_PX` из `sheet.js`.
7. Перебор: свой `setInterval` от абсолютного `end`, снимать в `close()`/`tick()`; любой тап по экрану закрывает.

## Вид

- Хост в `body`, `position: fixed; inset: 0; z-index: 1000`; вход/выход — `opacity` + `translateY`, токены `--t-enter`/`--t-exit`. На десктопе колонка `#app` 412px: проверить.
- Кольцо — `<button>` с SVG 300x300: 60 `<g rotate>` с `<rect>`; длина риски через `scaleY` (`transform-box: fill-box`, origin 50% 0): текущая 1.8, две следующие 1.3, погасшие opacity 0.14.
- Ореол — два слоя `radial-gradient(closest-side, 20% / 8% на 55% / 0)`: фиолетовый (отдых и последние 10 с) и розовый (перебор); фаза меняет только их opacity.
- Цифра `aria-hidden`, `tabular-nums`. Имя — `islandLabel(nx)`, ниже `i+1/N · nextSetLine(nx, t)`; данные через `textContent`.

## Осталось

- Весь код, версия (на 26.12 свободна 1.27.305), `npm run build:sw`, CHANGELOG.
- Тесты: `test/rest-full.test.js` (арифметика, флаги OFF, проводка, три языка) и `test/e2e/rest-full.spec.js`. Образец e2e: `test/e2e/island-session-end.spec.js`, отдых там 30 с через `DB.Settings.set('rest-duration', …)`.
- Скриншоты трёх фаз: 360px и светлая тема. Гейт, PR с флагами OFF, зелёные чеки.

## Чекпоинт 2 (код есть, 1.27.305)

**Коллизия версии:** 1.27.305 взяла и локальная `claude/panda-rive-4` (`819b85d6`, 26.12). Перед пушем: `git fetch origin`, сверить `js/version.js` в `origin/main` и `git log --all -G"1\.27\.30[5-9]" -- js/version.js`; кто вливается вторым, берёт следующий свободный номер (version.js, package.json+lock, CHANGELOG, `build:sw`).

Unit: 2 красных — `dynamic-island.js` длиннее 895 строк (вынести REST-FULL-проводку в модуль) и храповик AUD-1 (`innerHTML` в `rest-full.js` → `createElement`). Потолки не поднимать. E2e: 6 из 8 зелёные, в тесте фаз поправлен локатор «Закрыть», не перепрогнан. Скриншоты фаз (`test-results/`) не просмотрены. Дальше: гейт, PR.
