# BOARD — Athlete Pro Hybrid Harness (Claude + Gemini)

> **Не хардкодить живые PR, SHA, worktree и очередь:**
> - Живой срез PR / worktree / коллизий версий: `node scripts/harness-hook.mjs board`
> - Продуктовая очередь карточек: `NEXT_SESSION.md`
> - Формат вывода агентов: **Table-First** (таблицы вместо прозы, ≤3 строк текста вне таблиц).

## 1. Контракт дорожек (WIP-лимит = 2: 1 Claude + 1 Gemini)

| Дорожка | Агент | Ограничение |
|---|---|---|
| Lane 1 | Claude (`Opus 5.6` / `Sonnet 5.6`) | Макс. 1 активная ветка; файлы `Lock` не пересекаются с Lane 2 |
| Lane 2 | Gemini (`Helium` / `Neon` / `Carbon`) | Макс. 1 активная ветка; кросс-ревью `#devil` для Lane 1 |

## 2. Шкала стадий (%)

| Stage | % | Обязательное условие перехода |
|---|---:|---|
| `Queued` | 0% | Карточка в `NEXT_SESSION.md`, файлы `Lock` свободны |
| `Plan` | 10% | 4-блочный бриф готов, worktree создан от свежего `origin/main` |
| `Code+Unit` | 40% | Код + тест зелёные (**версию, `sw.js` и `CHANGELOG.md` НЕ трогать**) |
| `Devil` | 60% | Кросс-модельный `#devil`-проход (`Claude ↔ Gemini Neon`) закрыт |
| `Gate+Bump` | 80% | `0` других продуктовых PR в `board` → `rebase` → бамп версии → `build:sw` → гейт `exit 0` |
| `PR+CI` | 90% | `gh pr create --base main`, все чеки зелёные, `npm run premerge -- <PR>` = `0` |
| `Done` | 100% | `gh pr merge --rebase --match-head-commit <sha>` + `git worktree remove` + `git branch -D` |

## 3. Страховки (Circuit Breakers)

| Страховка | Правило | Механизм |
|---|---|---|
| **WIP ≤ 2** | Не открывать 3-ю ветку, пока 2 активны | `WIP>2` в `node scripts/harness-hook.mjs board` |
| **Очередь версий** | `js/version.js`, `package*.json`, `sw.js`, `CHANGELOG.md` править только на `80%` | `VERSION_QUEUE` / `VERSION_CLASH` + `npm run premerge` |
| **Хук контекста** | `PreCompact` пишет JSON-чекпоинт в контекст | `.claude/settings.json` → `scripts/harness-hook.mjs` |
| **Бюджет сессии** | С `150k` довести начатое, с `250k` новая работа закрыта, готовое довести можно (на 02.01.2027; источник — `SOFT_LIMIT` / `HARD_LIMIT` в хуке). Автокомпакт с хуком не откалиброван: при `50%` в декабре срабатывал на `204–241k` | `~/.claude/hooks/session-budget.mjs`; автокомпакт — `.claude/settings.json` |
| **Гигиена worktree** | Карточка не `100%`, пока worktree и локальная ветка не удалены | `git worktree list` + `npm run inventory` |
