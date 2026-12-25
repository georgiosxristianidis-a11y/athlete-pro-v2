# HANDOFF: Rive-панда (флаг `panda-rive`, OFF)

> Итог 26.12: код вливается веткой `claude/panda-rive-4`, версия 1.27.305. Номер PR: `gh pr list --state all --head claude/panda-rive-4`.
> В архиве, потому что кода по карточке не осталось; открыто только поле Gio.

ЦЕЛЬ: Rive-панда на FAB, в P.A.N.D.A. Core (орб 140px + зеркало 44px) и на онбординге вместо видео. Дефолт OFF, тумблер в Лаборатории.

## Сделано

- Исходник `~/.gemini/antigravity/scratch/panda-mesh-rive`: добавлен boolean `showDock` (id `0:75`, false). При false `draw()` не рисует док, `findPill()` возвращает nil, взгляд ловится по всей морде. `--verify` 0/0, `inspect` problems пуст.
- Подпись: Workspace Gio_Design (1774432) закреплён в `rive.yaml`, `rive . --publish --format=json` = 0, 114488 байт, `watermarked` не сообщалось, все 8 картинок внутри файла. Потрачена одна публикация из лимита; без правки исходника не повторять.
- Подписанный файл лежит в `build/panda-mesh-rive.riv` исходника. В репо лежит третья подпись, см. «Состояние 26.12».

## Шаг 0 закрыт 25.12: движения узлов доходят до веба

- Причина: `--publish` вырезает имена узлов, `ab:node(...)` в скрипте получал nil и молча пропускал запись. Лечение: `exportName="true"` на 23 узлах `scene.rml` (менялось только это). Новый узел в `ab:node` = тот же атрибут.
- Повторная подпись: 114735 байт (позже заменена третьей, см. «Состояние 26.12»).
- Кадры из браузера (GPU): взгляд влево и вправо, прищур, осуждение, радость видны в `canvas` и `webgl2`, внешних запросов нет. Радость = голова и брови вверх, подскок; улыбки нет, рот на фото грустный.
- Рантайм: `@rive-app/canvas`, 1,18 МБ gzip против 1,36 МБ у `webgl2`. Параметр `stateMachine`, не `stateMachines` (устарел); `shouldDisableRiveListeners: true`.

## Решения Gio

- CSP: только `'wasm-unsafe-eval'` в `scriptSrc` (`server.js`), ничего сверх.
- Workspace 1774432. Только `--publish` (локальный файл), не `--publish=web` и не `rive push`.
- PR; мёрж `gh pr merge --rebase --match-head-commit <полный SHA>` при 100% зелёных, без `--auto`.

## Состояние 26.12: код закончен, версия 1.27.305

- Проверено в браузере с ON: кнопка 62px (морда читается, зум не нужен), Core 140px и зеркало, пустой главный, reduced-motion, возврат на главный. `lookY` -1 вверх, +1 вниз.
- Взгляд прямо исправлен по просьбе Gio («остекленевший»). Причины: центры радужек стояли шире старого рига (111.2 против 104.8 в координатах 512), `chew` растил всю радужку в 1.05, шторка века срезала верх глаза.
- Лечение в исходнике (`physics.luau`, `scene.rml`): радужки сведены к носу, радужка обычного размера, шторка в покое убрана. Третья подпись: 114591 байт, `watermarked` нет, именно этот файл лежит в `assets/panda-rive/panda-coach.riv`.
- 1.27.307: поле Gio дало «качается как пьяная». Базовое `chew` физики = покой, в Rive это анимация жевания: вход `chew` держим в false (`idle`), `lookX` = `gaze * 0.5`.
- Осталось поле Gio: телефон, расход батареи. У «радости» улыбки нет: рот на исходном фото грустный.
- Playwright: фильтр `panda-rive` совпадает с путём ворктри и запускает всю сюиту, указывать файл целиком.

## Карта кода

- VM `PandaCoachVM`, артборд `PandaCoach` 512x512, `State Machine 1`. Настроения булевы: ставить одно, остальные false. Приоритет: cheer, squint_watch, check_watch, judge, chew, watch, idle. `lookX`/`lookY` -1..1.
- Входа для `triggerSniff`, `triggerBreathPulse`, `triggerBlink` в VM нет: методы обязаны существовать, выразить взглядом или настроением. Тычок в морду живёт только в `pointerDown` внутри Rive.
- `pointerMove` в Rive сам пишет `lookX`/`lookY`: при своём вводе слушатели Rive отключить. `isTouchScrollEnabled` false гасит `touchstart`, для FAB `pointer-events: none`.
- `advance()` всегда true: Rive сам не засыпает, цикл останавливает наш pause (`document.hidden`, IntersectionObserver, внешний). Не больше одного WebGL-контекста.
- `mascot-host.js`: ветка `rig-25d` в `mountFabMascot` = образец. `syncFabEngineVisual` ищет `.panda-rig-canvas`, добавить `.panda-rive-canvas`. Откат: риг, затем SVG.
- Core: `js/intel.air-hero.js:533-545`. CSS рядом с `css/claude.css:179` и `css/intel.css:2240`.
- Видео панды: пустой Home, `js/dashboard.js` `_buildEmptyState` (361), `_hydrateMascot` (423), вызов 899-907, пауза по навигации 103-105, перетаскивание 453, звук 83. Другого видео панды в `js/` и `index.html` греп не нашёл; что Gio зовёт онбордингом именно этот экран, следует только из этого.
- `js/claude.view.js:187` прячет FAB по селектору `.empty-dash-mascot video`: расширить на Rive, иначе две панды на экране.
- Флаги: `js/flags.js` около 308, 413, 435. Лаборатория: `js/locale.lab.js:34-42`, `85-93`, `136-144`; `js/profile.js:446` и `468`.

## ГДЕ СТОП (спросить Gio, не мёржить)

- `--publish` сообщил `watermarked`, упёрся в тариф или вход.
- Нужен подъём потолка бюджета или CSP сверх `wasm-unsafe-eval`; чек красный по причине вне задачи.

НЕ ТРОГАТЬ: `panda-rig.js`, `panda-rig-physics.js`, `panda-video.js`, `panda-mood.js`, `panda-atlas.js` (`js/shared/`), `assets/panda-rig/*`, видео панды, дефолт флага.
