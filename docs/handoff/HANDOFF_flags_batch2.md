# HANDOFF — внедрение флагов, пачки A–D

> Разбор 27.12 на базе `c42f4840` (1.27.308). Gio: флаги испытаны в поле, 4–5 пропустить,
> остальные включать поэтапно. Код флагов НЕ менялся. Порядок пачек и исключения — за Gio.

## Поле Gio

> Переехало из `NEXT_SESSION.md` 31.12 дословно, номера прежние. Тумблеры — Профиль → Лаборатория.

4. HOME-1 — `streak-weeks` (ON): поле на живых данных
5. WSET-2b — значки E (`badge-ladders` ON): поле на живых данных
6. FIELD-7 — `rest-next-set`: вес × повторы в паузе, зал
7. HOME-3 — `home-matter` (ON): материя 12 с
8. FIELD-6 — `gym-equipment` (ON): чек-лист снарядов, зал
9. REST-COUNT — `rest-island-count` (ON): отсчёт паузы в острове, зал
10. DATA-1 — `exercise-registry`: гантели не жим штанги
11. DATA-2 — `history-records`: «Мой максимум», стаж, сверка на экспорте
12. DATA-3 — `stats-families`: жим ногами и штанга на Stats
14. SWAP-1b — `swap-quick`: полоса замены на карточке, зал, узкий экран
15. ANL-A1/A2, `cal-sheet` — календарь: тап по дню, «Вернуть», «назад»
16. CORE-02/03 — `core-ready-strip`, `core-composer-dock`: Core
17. HINT-1/2 — `exercise-eq-name`, `muscle-badge-ds` (бейдж мышцы): зал; вычитать el

## Замеры

57 булевых флагов: 16 ON, 41 OFF.

| Прогон | Результат |
|---|---|
| `npm test` как есть | 2577/2577 |
| `npm test`, 36 флагов ON | 34 fail: проверки «дефолт OFF», счёт по старым числам, дайджест `sw.js`, версия |
| e2e chromium, те же 36 ON | 141 pass, 40 fail, 1 flaky |
| e2e chromium, 30 ON (без шести из списка ниже) | 178 pass, 4 fail — все четыре проверяют «флаг OFF» |

36 = все OFF кроме `drum-*`, `frame-meter`, `sw-cache-first`, `core-photo-generate`. webkit не гонялся.

Причины e2e (по строке ошибки; подтверждено повторным прогоном: без них эти падения ушли):

- `rest-fullscreen-auto`: `#rest-full` перекрывает чекбоксы, «+15», «Пропустить»
- `stats-premium-header`: нет `#an-period-btn` / `#an-cal-btn` (overlay-back, cal-sheet)
- `panda-rive`: нет `.panda-rig-canvas`
- `core-composer-dock` / `core-on-device` / `core-ready-strip`: нет `.intel-b1-cta`, сегмента биометрии
- `boot-cascade.spec.js:261` (reduced-motion на Stats) тоже ушёл: это один из шести, какой именно — не выяснено, проверить в пачках C и D

## Вердикты (41 OFF)

| Группа | Флаги | Почему |
|---|---|---|
| A — только вид (10) | `ppl-capsule` `muscle-badge-ds` `exercise-eq-name` `ob-lang-seg` `cmd-pill` `header-island-safe` `room-journal` `settings-calm` `core-local-chip` `cal-sheet` | цифры и записи не меняют |
| B — зал и Главная (9) | `rest-skip-undo` `rest-island-count` `rest-fullscreen` `swap-quick` `gym-equipment` `streak-weeks` `boot-cascade` `home-matter` `badge-ladders` | меняют поведение; откат тумблером |
| C — Core, вместе (3) | `core-ready-strip` `core-composer-dock` `core-on-device` | переносят блоки, старые e2e-входы не находятся |
| D — цифры (8) | `exercise-registry` `history-records` `stats-families` `weekly-calendar` `stats-range` `gym-time` `stats-premium-header` `working-sets` | другие числа; сверка до/после на экспорте Gio |
| Отдельными PR (4) | `sw-cache-first` `backup-lock` `weight-fill` `panda-rive` | доставка обновлений · забытый пароль = потерянная копия · пишет веса · загрузка и замена рендера |
| Не включать (7) | `drum-virtual` `drum-window` `core-photo-generate` `frame-meter` `rest-fullscreen-auto` `core-local-insights` `rest-next-set` | провал в поле · не допилено · отладка · выбор пользователя · поглощён `rest-island-count` |

## Оговорки

- `working-sets`, `weight-fill` не в `LAB_FLAGS`: тумблером на телефоне не проверить.
- `exercise-eq-name`, `muscle-badge-ds`: греческий не вычитан (NEXT_SESSION).
- `stats-premium-header` прячет чип «Ср. время»; замена — `gym-time`, включать вместе.
- `home-matter` требует `home-feed-a` (ON).
- `badge-ladders` никогда не был ON (`git log -G`), NEXT_SESSION утверждал обратное.

## Как делать пачку

1. PR на пачку: дефолт в `js/flags.js` + комментарий, тесты «дефолт OFF» перевернуть, старый путь в e2e гонять с `ap-flag-<имя>=0`.
2. Бамп `js/version.js` + `package.json`+lock, `npm run build:sw`, CHANGELOG.
3. Гейт: lint, `npm test`, e2e **отдельно**, `--workers=2`. Живая проверка 375 px на чистом профиле.
4. Порядок: A → B → C → D.

## Решение Gio 27.12 — перекрывает таблицу вердиктов

НЕ включать: старые Core-флаги с синим дизайном (пачка C целиком: `core-ready-strip`,
`core-composer-dock`, `core-on-device`) и автосвап (`swap-quick`, убрать из пачки B).
Уточнить у Gio: `core-local-chip` (Clean-UI, в пачке A, в wip-коммите уже ON) — тоже из «старых» или нет.
Порядок теперь: A → B (8) → D.

## Пачка A сделана (27.12, 1.27.309)

10 флагов группы A включены, включая `core-local-chip` (Gio: «продолжи как есть»; вопрос «из старых?»
прямого ответа не получил). Дальше пачка B без `swap-quick` (8), затем D. Детали — CHANGELOG.

## Пачка B сделана (30.12, 1.27.327)

8 флагов группы B включены, `swap-quick` и пачка C остаются OFF. Старый путь в e2e гоняется с
`ap-flag-<имя>=0` (`boot-cascade.spec.js`, `lab-gesture.spec.js`, `rest-full.spec.js`). Дальше D. Детали — CHANGELOG.

## Пачка D сделана (30.12, 1.27.328)

Включены 7 из 8. `working-sets` OFF, тумблер в Лаборатории: ждёт поля Gio (снижает прошлый тоннаж и значки).
Не сделано: сверка 1ПМ, DOTS и скора до/после на экспорте Gio.
