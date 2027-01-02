# NEXT SESSION — Athlete Pro

> Читать первым. **Роутер, а не состояние:** указатель на карточку, контекст — в хендоффе.
> CI-PW-IMG и хвосты CI — `HANDOFF_launch_track.md`, в конце.

## Куда идти за работой

**Трек запуска — `docs/handoff/HANDOFF_launch_track.md`.** Приоритет — стабильность, не косметика: сперва
числа и сбои, потом вид. Маскот (PANDA-*/SKIN-1), TTS, HUD ждут.

**За Gio (решения и поле), блокируют запуск.** Тумблеры — Профиль → Лаборатория; новые флаги OFF (`dedupe-content` ON с LAB-2, `home-feed-a` ON с HOME-2, `muscle-lumen` ON с LUMEN-3):

1. `LAUNCH-10` п.1 на Android и `SERVER_KEY_MONTHLY_CAP_USD=1` на Vercel prod (BUDGET-1, Gio 12.10) — выставлен ли?
2. **Поле флагов:** пачки A–D — `HANDOFF_flags_batch2.md`; отдельно `sw-cache-first`; срез и приоритеты — `HANDOFF_diagnostics_2026-12-30.md`
3. **CORE-9:** живой прогон `scripts/coach-eval.mjs` (`HANDOFF_core.md`)
4. Развилки и мокапы — `HANDOFF_data_logic.md` § Развилки Gio
5. **Поле по карточкам** (Главная, зал, Stats, календарь, Core, греческий) — `HANDOFF_flags_batch2.md` § Поле Gio

**Агенту, по порядку (карточка = PR = бамп версии; параллелить нельзя):**

0. UX — `HANDOFF_ux_irritants.md` § Порядок (дальше код P3 по одной; 2b, 2h–2j — поле), затем UX-1f…l (`HANDOFF_ux_mechanics_audit`)
1. `ANL-ALT` — закрыть после поля DATA-3 (поглощена ею)
2. Фон, по одной за PR: A10 и `AUD-*` (хендофф Cursor, § Аудит 09.11)
3. Хвост HOME-1: `insights.engine._computeStreak` в днях — решение Gio
4. **`GEAR-1`** к коду; **`HOME-4` (флаг `burst-events`) и волна MOTION и `UI-PAT` — косметика, `HANDOFF_motion_pro.md`
5. `HANDOFF_analytics_audit`: `ANL-A3…A11`; § ANL-M — Neon за `muscle-sets`, ревью LEAD; начинать с M0
6. **Clean UI** — `HANDOFF_clean_ui.md`: ANL-CAL-SHEET, PROF-S1 (OFF, поле); I18N-1…4 (аудит 14.12), развилка языка ИИ за Gio

**После `LAUNCH-10`:** `USAGE-4`, `BOOT-2`/`BOOT-3`, `PROG-0`.

- **Поле — Android**, iPhone отложен. **webkit в Playwright не снимать** — единственный сигнал по Safari
- **Невлитые ветки** — `npm run inventory`; вердикты **HYG-7** за Gio

Остальные линии **заморожены в `docs/_archive/`** — пауза, не отмена; брать оттуда решением Gio после LAUNCH-10.

## Правило файла

**Числа и SHA здесь не хранятся** — протухают от мёржа. Добывать:

```bash
git fetch origin && git rev-parse --short origin/main
npm run preflight && npm run inventory && npm run smoke:prod && npm run docs:budget
```

Версия — `js/version.js`, done — `CHANGELOG.md`, роадмап — `docs/ROADMAP_elite_athlete-pro.md`, долг — `docs/ARCHITECTURE_SCORECARD.md`.
**Строка роутера ≤200 символов** — иначе в хендофф.

## Барьеры репозитория

- **PROT-1:** чеки `test`+`e2e`+`drift` (strict), PR, linear history, `enforce_admins`; хук `pre-push`; состояние — preflight, сторож — `main-watchdog.yml`.
- **Галочка ≠ чеки:** Vercel `combined status` врёт при нуле check-runs → `gh api repos/:owner/:repo/commits/<sha>/check-runs`.

Порт :3000 — Gio, превью — 3001. Запуск, e2e, SW, lhci — `docs/CONTRIBUTING.md` § Технические заметки.
