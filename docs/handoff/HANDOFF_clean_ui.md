# HANDOFF — Clean UI: календарь Stats, настройки Профиля, язык

> Решения Gio 14.12 по мокапам «было / A / B» (375px, тёмная тема). Повод — «много ярких
> цветов, UI перегружен, не хватает премиальности». Карточка = PR = бамп версии, по одной.
> Порядок: ANL-CAL-SHEET → PROF-S1 → I18N-AUDIT (аудит без кода, можно параллельно).

## Общий закон стекла (обе UI-карточки)

Нижний лист — Tier 2 «floating glass» из `.claude/rules/design.md`: `backdrop-filter`
blur + saturate, полупрозрачный `--c-bg-2`, hairline `--c-border-h` сверху, тень `--elev-3`,
safe-area снизу. Blur разрешён только по whitelist `test/air-guard.test.js` — новый
селектор листа вписать туда тем же PR, не обходить. Скрим под листом — затемнение без blur.
Проверить на Android (поле) и в webkit-Playwright: без `-webkit-backdrop-filter` Safari
рисует плоско. Fallback без поддержки — непрозрачный `--c-bg-2`, не прозрачная дыра.

## ANL-CAL-SHEET — календарь Stats в лист

- **ЦЕЛЬ:** календарь по умолчанию свёрнут: иконка справа в шапке Stats открывает сетку месяца
  в нижнем листе (`js/shared/sheet.js`). Ячейка без плитки и PPL-заливки; день с тренировкой —
  цифра `--c-text-1` + одна PPL-точка (`pplColor()`), день без — цифра `--c-text-3`;
  **сегодня — нейтральный контур 1px `--c-text-3`** (`--c-border-h` на OLED не читается),
  зелёное кольцо `--c-accent` уходит.
- **ГДЕ:** `js/analytics.view.js` (`_drawCalendar`, `refreshCalendar`, разметка `#cal-card`),
  `css/analytics.css` (`.cal-*`), `js/analytics.hero-header.js` (`analytics:heroCal`). Сетку —
  в новый `js/analytics.calendar.js`, ленивый `import()` по тапу: структура и отложенный DOM.
- **ЗА ФЛАГОМ** `cal-sheet` (OFF), легаси-карточка жива рядом (Strangler-Fig).
- **МИНЫ:** кнопка hero (`stats-premium-header`) скроллит к `#cal-card` — перенаправить в лист;
  `refreshCalendar` обязан обновлять и лист, и экран под ним; лист дня (`cal-picker`) поверх
  листа — системная «назад» закрывает верхний (UX-1f); полевой чек ANL-A1/A2 «скролл на месте»
  при ON устаревает — переписать в `NEXT_SESSION`. Контраст `--c-text-3` на `--c-bg-2` ≥4.5.
- **ГЕЙТ:** `npm test` + `npx playwright test` (новый e2e: тап по иконке → лист → тап по дню →
  picker → «назад» ×2), бамп версии, `npm run build:sw`.
- **ГДЕ СТОП:** флаг OFF влит, e2e зелёный, поле Gio. Включение по умолчанию — отдельный PR.
- **НЕ ТРОГАТЬ:** `analytics.weekly-chart.js`, данные `calendarDayMarkers`.

**Статус 14.12 — сделано за флагом `cal-sheet` (OFF), 1.27.277:** `js/analytics.calendar.js`, e2e `cal-sheet.spec.js`. Осталось поле Gio (`NEXT_SESSION` п.16); включение по умолчанию — отдельный PR.

## PROF-S1 — настройки Профиля: вариант A + строки-значения

- **ЦЕЛЬ:** в `#profile-settings-block` зелёный остаётся только на свитчах (`.switch.on`);
  иконки монохром (`--c-surface-h` + `--c-text-2`, долой `--c-accent-bg`/`--c-blue-bg`);
  убрать дубль заголовка внутри карточек «Резервная копия» и «Поделиться» (секция-лейбл
  остаётся, дата бэкапа — на виду). **Язык и Единицы — приём 1:** строка «Язык — Русский ›»,
  тап открывает лист выбора (English / Русский / Ελληνικά, галочка у активного, строка 44px);
  так же kg/lbs. Сегмент Темы — нейтральный (активный `--c-surface-h` + `--c-text-1`).
- **ГДЕ:** `js/profile.view/settings.js`, `css/profile.css`, лист — `js/shared/sheet.js`.
- **КАК:** CSS-модификатором на `#profile-settings-block` под флагом `settings-calm` (OFF);
  разметку не копировать — копия за флагом уже раз пробила бюджет прекеша (F-7). Карточки
  данных не сливать (решение DATA-1). Хендлеры `settings:setLang`/`setUnit` переиспользовать.
- **ГЕЙТ:** `npm test`, e2e смены языка и единиц через лист, бамп версии, `build:sw`.
- **ГДЕ СТОП:** флаг OFF влит, мокап сверен скриншотом 375px. **НЕ ТРОГАТЬ:** Лабораторию (LAB-3).

## I18N-AUDIT — каша языков (аудит, без кода)

- **ЦЕЛЬ:** найти все места, где текст идёт не на языке из настроек: названия упражнений,
  меню, советы/insights, уведомления, ответы и подсказки P.A.N.D.A. (коуч, TTS), экспорт.
  Итог — таблица «место · что видно · откуда язык · фикс · P0-P3» в этом хендоффе и карточки.
- **ГДЕ ИСКАТЬ:** `getLang()`/`isRu()` (единственный источник, память `i18n-language-source`),
  `navigator.language`/`localStorage` в обход, хардкод-строки в `tri()`-пропусках, имена
  упражнений из сидов/реестра (DATA-1), промпт коуча (`claude.store.js`, `routes/coach.js`) —
  передаётся ли язык и держит ли модель его на всём ответе.
- **РАЗВИЛКА ДЛЯ GIO (в конце аудита, мокапом):** язык ассистента = язык интерфейса (рек.,
  ноль настроек) / отдельная строка «Язык ассистента» в настройках ИИ.
- **ГДЕ СТОП:** таблица + карточки фиксов + развилка показана. Код не править.
- **СТАТУС:** аудит сделан 14.12 (база `71071016`), карточки ниже. Обходов `navigator.language`
  /`localStorage` в UI нет; RU/EN-тернарии почти все переведены на `tri()` (277 вызовов).

### Итог аудита (P1 — видно Gio каждый день, P2 — видно иногда, P3 — EL/служебное)

| Место | Что видно в RU | Откуда язык | Фикс | P |
|---|---|---|---|---|
| Имена упражнений вне Train: `dashboard.js:1031,1077,1243,1265`, `analytics.strength-curves.js:231`, `analytics.all-exercises.js:24`, `journal.view.js:199`, `intel.view.js:1130`, `features/pip.js:179`, `txt-export.js:219,243` | «Bench Press», «Leg Press» | сырое `ex.name`; `exerciseLabel()` зовут только `workout.view/*` | один хелпер имени для показа на всех экранах | P1 |
| Плато на Home: `progressive-overload.js:215-217` → `dashboard.js:1266` | «Try 75kg for 2 weeks…» | литералы EN | `tri()` | P1 |
| Карточки P.A.N.D.A.: `intel.view.js:331,485,814,817,830,836` | «Weekly Intel», «Wins», «Leaks», «Vision Input» | литералы EN | `t()`-ключи | P1 |
| Настройки: `profile.view/settings.js:291-292` | «P.A.N.D.A Assistant / Floating AI Bubble» | литералы EN | `tri()` (бренд P.A.N.D.A. оставить) | P2 |
| Облако: `supabase-check.js:65,69,81,155,157,187` | «Cloud Sync», «Not configured», «Offline», «Timeout» | литералы EN | `tri()` | P2 |
| Мелкие: `passport-hero.js:123` «Edit Metrics», `athlete-room.js:518,577` «Remove photo», «Value», `privacy.view.js:69,254,284,328` «Privacy mode», «Close», `analytics.view.js:169,171,353` «Workout Heatmap», «Close», `analytics.cal-picker.js:64` «Log Workout», `chamber-pill.js:162` «Complete», `modals.js:199` | англ. подписи/aria | литералы EN | `t()`/`tri()` | P2 |
| Даты: `analytics.store.js:361` (подписи недель графика объёма) | «Dec 9» | `toLocaleDateString('en')` | `getLang()` | P2 |
| Число тоннажа: `workout.view/handlers.js:962` | разделитель по ОС | `toLocaleString()` без языка | `getLang()` | P3 |
| Озвучка: `routes/coach.js:289` | EN/EL-текст с русской инструкцией | промпт TTS всегда RU | инструкция по `lang` | P2 |
| Генерация плана: `routes/coach.js:54-102` | `notes` модели на EN | `lang` не передаётся | `lang` в схему; вызова из UI сейчас нет — сперва решить, жив ли | P3 |
| Insights в снимок коуча: `insights.engine.js:54-160` | в UI не выходят, идут в контекст модели | EN | не править: ответ держит «Respond in …» | P3 |
| EL: имена упражнений (0 из 170 `nameEl`), реестр `exercise-labels.js:21-24`, `block-names.js:45` | англ. у греческого UI | фолбэк EN | словарь EL отдельной карточкой, когда EL станет целью | P3 |
| CSV-экспорт: `csv-export.js:10` | шапка EN | машинный формат | оставить | — |

Коуч и уведомления чистые: `/api/coach` получает `lang` с фронта, промпт «Respond in {lang}»
(`routes/coach.js:607-627`), weekly-report и biometrics тоже; уведомление отдыха — `tri()`.

**Развилка для Gio** — язык ассистента:

```text
A (рек.)  Профиль › ИИ:  [Движок  Gemini ›]                  ← язык = язык интерфейса, строки нет
B         Профиль › ИИ:  [Движок  Gemini ›] [Язык ассистента  Как в приложении ›]
```

A уже работает в коде (`routes/coach.js:607`, «решение Gio») — ноль настроек; B нужен, только
если интерфейс на одном языке, а ответы хочется на другом. До решения ничего не меняется.

### Карточки фиксов (по одной = PR = бамп версии; после ANL-CAL-SHEET и PROF-S1)

- **I18N-1 (P1) — имена упражнений на языке UI.** ЦЕЛЬ: все экраны из строки 1 таблицы зовут
  один хелпер показа (`exerciseLabel` + библиотека), `ex.name` как ключ не трогать.
  ГЕЙТ: unit на хелпер + e2e «RU → Home/Stats/Журнал без Bench Press». НЕ ТРОГАТЬ: ключи
  истории/1RM, алиасы планов. `analytics*.js` — только после влития ANL-CAL-SHEET.
- **I18N-2 (P1-P2) — хардкод-строки EN.** ЦЕЛЬ: строки 2-6 таблицы через `t()`/`tri()`, EL
  тоже. ГЕЙТ: `npm test`; новый гард «литерал текста в шаблоне вне `t/tri`» — отдельным PR.
- **I18N-3 (P2) — даты и числа.** `analytics.store.js:361`, `handlers.js:962` на `getLang()`.
- **I18N-4 (P2) — ИИ-маршруты.** TTS-инструкция по `lang`; `/generate-plan` — `lang` или
  удалить как мёртвый (`fetchGeneratedPlan` без вызовов).
- **Вне языка, замечено попутно:** `analytics.all-exercises.js:23-24` вставляет `c.name` в
  HTML без `esc()` — имя упражнения вводит сам пользователь; чинить с I18N-1 или отдельно.
