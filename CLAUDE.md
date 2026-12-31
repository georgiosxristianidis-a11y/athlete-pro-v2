# CLAUDE.md — Athlete Pro

> Мультиагентная разработка: Claude Code + Gemini Pro + Antigravity.

## Multi-Agent Protocol

- **База — только `origin/main`.** `git fetch origin && git checkout -b <инструмент>/<карточка> origin/main`; долгоживущего trunk нет (O-3). Префикс claude/ обязан совпадать с трейлером коммитов (cursor/ отключён 20.09 — блок) — гард `scripts/check-branch-prefix.mjs`, обход `PREFIX_OK=1`.
- **Хендофф** — `NEXT_SESSION.md`, читать первым. Незакоммиченные диффы — возможно живой WIP другого агента, сверяться, не откатывать вслепую.
- **Декомиссия инфры = чеклист 4 мест:** правила/доки · ветки/worktree · remote · GitHub · Vercel. Закрыть 3 из 4 = мина. Дефолт-ветку сторожит `preflight`.
- **Дрейф базы** — `scripts/check-branch-drift.mjs` (pre-push + job `drift` в CI), блокирует пересечение по файлам, не отставание. Обход: `DRIFT_OK=1 git push`.
- **«Линию не вливать» = строка в `REJECTED_LINES`** (`scripts/rejected-lines.mjs`) тем же PR, якорь SHA, не имя ветки. Гоняется в preflight/pre-push/CI. Обход: `DONOR_OK=1 git push`.
- **Правила дрейфуют с чекаутом** — недрейфующий слой только CI и настройки GitHub, дубль гарда в CI обязателен. Странное поведение → `git log origin/main -- CLAUDE.md`.
- **Зелёный гейт отвечает только на свой вопрос** (SCA/SAST/тесты — каждый про своё). Число в гейте сверять с базой репо.
- **Кода нет на месте → `git log origin/main -- <файл>`**, не гипотеза: почти всегда «влито в main, у тебя старая база».
- **Аномалия в фоновом шуме — проговорить вслух, не игнорить.**

## Где что лежит (закон структуры, H-3)

Гейт — `test/repo-hygiene.test.js`; карта папок, разборы инцидентов, Antigravity — `docs/RULES.md` § Карта репозитория.

- **Корень** — только entry-точки, конфиги и 5 доков; новый док в корне = красный `npm test`. Одноразовые скрипты не коммитить.
- **Хендофф** (`docs/handoff/`) живёт, пока есть невзятая карточка; все влиты → переезд в `docs/_archive/` тем же PR.

**Бюджет горячего пути:** `CLAUDE.md` ≤3000 ток, `NEXT_SESSION.md` ≤2000, сумма ≤5000. Сторожит `test/docs-budget.test.js` (`npm run docs:budget`). Жёлтая зона с 80% суммы (4000): WARN на старте → резать сразу, потолок не поднимать; детали — в `.claude/rules/*.md`, `docs/RULES.md`, хендоффы.

## Session Protocol (ассистент ОБЯЗАН)

- **Старт:** `npm run preflight` (ненулевой exit — чинить до работы). Спросить «одна цель на сессию?»; расплывчато → переспросить.
- **В процессе:** напоминать «Коммит?» / «Чекпоинт?» после куска; задача = ветка = сессия до мёржа; длинно/влито → коммит, хендофф, предложить `/clear`, новую не открывать.
- **Финиш:** короткий хендофф (узкий, не god-object) + обновить память.
- **Закрытая карточка сжимается, не дописывается** — 3-5 строк, детали в CHANGELOG и память.
- **Verify-over-trust:** «готово» (вкл. Gemini) — гипотеза, пока gate-команда не даёт 0; показывать фактический вывод.
- **Причина, потом ошибка:** сперва root cause, потом фикс.
- **Изоляция:** агенты пишут только в свой worktree; вливает LEAD после гейта.
- **Влитие только через PR:** свежий `origin/main` → гейт → `gh pr create --base main` → зелёные чеки → `gh pr merge --rebase --match-head-commit <sha>`, без `--auto`. Отстала — `git rebase origin/main`, перегнать гейт, снова PR.
- **«Влито» = `git cherry origin/main <ветка>` без `+`** (rebase-мёрж меняет SHA; ancestry=0 — лишь быстрый плюс) → `git branch -D` своей ветки — remote снимет GitHub, worktree автоархив. Gemini/panda не трогать. Тег — только отвергнутым. Ревизия — `npm run inventory`.
- **Рекомендация, не меню:** лучший вариант + строка «почему»; решает человек.
- **Вывод и доска:** Table-First (таблицы, ≤3 строк прозы); WIP≤2 — `docs/handoff/BOARD.md` (`node scripts/harness-hook.mjs board`); бамп версии только перед PR.
- Ресёрч — субагентом, в main только итог.
- **Бриф агенту** — скилл `agent-brief`: копировать целиком, не пересказывать.

## Architecture · Design

Спеки грузятся по путям: `.claude/rules/architecture.md` (в нём и **конвенции правки кода**), `.claude/rules/design.md`. Железное: цвета и типографика только через токены `css/base.css :root`, сырые hex/px/веса запрещены.

## Rules

- **Версия:** правка `js/`/`css/` = новый номер в `js/version.js` + `package.json`+lock (`npm install`). Гейт: `version-sync`, `version-bump-required`.
- **Миграции и потолки — отдельным PR** (`ceiling-bump-isolated`).
- **Анти-хрупкость:** риск — за флагом `js/flags.js` (Strangler-Fig); ветки <24ч от свежего main; застрял → `git checkout .` и дроби. Дефолты OFF, легаси не сносим — новый код рядом за флагом. Перед крупным — тег `checkpoint-<date>`.
- **Никогда не пушить в `main` напрямую** — только PR.

## Tests

- `npm test` — unit + integration; `npx playwright test` — e2e, отдельно; `npm run smoke:prod -- --wait 180` — релиз доехал? (без `--` флаг съест npm).
- **Счёт тестов не хардкодить:** `git fetch origin -q`, затем `git diff --diff-filter=A --name-only HEAD origin/main -- test/`. Пусто = сюита полная. Непусто → зелёный прогон не считается: ребейз на `origin/main`, перегнать гейт.
