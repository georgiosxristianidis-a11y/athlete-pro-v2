// @ts-check
/* ════════════════════════════════════════════════════════
   flags.js — Feature flags (Strangler-Fig safety switch)
   ────────────────────────────────────────────────────────
   Hide in-progress / risky code paths behind a switch so a broken
   rewrite is a one-line flip, never a desperate `git reset --hard`.

   Pattern (Strangler-Fig):
     import { flag } from './flags.js';
     if (flag('v2-workout-view')) renderWorkoutV2();
     else                         renderWorkoutLegacy();   // 100% working

   Defaults below are the source of truth (ship OFF for unfinished work).
   Per-DEVICE override without a deploy — flip from DevTools console:
     Flags.setFlag('v2-workout-view', true)   // try it
     Flags.setFlag('v2-workout-view', false)  // kill switch if it breaks
     Flags.allFlags()                          // inspect
   Override is stored in localStorage('ap-flag-<name>') = '1' | '0'.
   ════════════════════════════════════════════════════════ */

/** @type {Record<string, boolean>} New v2 paths default OFF until released. */
const DEFAULTS = {
  // PASSPORT-C+: Flighty quiet Passport C+ cover, Whoop/Bevel weekly tonnage curve,
  // seamless period tabs (All / years), Jade Bamboo streak and 5-metal artifact preview.
  // Default OFF; kill switch: Flags.setFlag('passport-c-plus', false)
  'passport-c-plus': false,

  // Add forward flags here, e.g.:
  // 'v2-workout-view': false,

  // PERF-DRUM: set-logger drums render a ~15-item window around the current
  // value instead of the full range (was 86% of the workout screen's DOM).
  // Kill switch on device: Flags.setFlag('drum-virtual', false)
  // 2026-07-09: default OFF — matches prod 1.21.1. The e4b2df6 scrollTop↔index
  // math fix proved insufficient in the field (weight still zeroed), so we fall
  // back to the proven kill-switch until virtualization is reworked.
  'drum-virtual': false,

  // DRUM-PERF-2 (flag 'drum-window'): set-logger drums render a ±20-item
  // window around the current value (DOM cap, fresh nodes each rebuild — no
  // recycling). Unlike 'drum-virtual', the window is NEVER rebuilt mid-scroll:
  // only at rest (scrollend commit / programmatic seek), so mandatory
  // scroll-snap cannot yank the position during a gesture — the exact
  // drum-virtual field-failure mode. Default OFF until Gio's field check.
  // Kill switch on device: Flags.setFlag('drum-window', false)
  'drum-window': false,

  // FAB-VIDEO: Claude FAB renders the live panda video with voiceover instead
  // of the SVG icon. Audio lives inside the mp4 track (one <video> = picture
  // and voice always in sync); the zoom is driven by video.currentTime, not
  // timers. Starts muted (autoplay policy), sound toggled by the mini button.
  // ON by default since SKIN-0 (2026-08-21): behind OFF nobody met the mascot
  // except the few who found the toggle in Profile, and the PANDA-SKINS
  // cosmetics line is built on top of a face that has to be on screen first.
  // Kill switch on device: Flags.setFlag('fab-video', false)
  'fab-video': true,

  // PANDA-1 «Бамбуковый счёт»: маскот перестаёт быть обоями и реагирует на
  // тренировку — мимика лупится внутри сегмента assets/panda-voice.mp4
  // (js/shared/panda-mood.js), перебор отдыха включает осуждение, в сводке
  // считается счёт «твои подходы vs его бамбук».
  // Рендерится в видео-FAB, поэтому читать ТОЛЬКО в паре с 'fab-video':
  // flag('panda-moods') && flag('fab-video'). Тумблер в профиле жмёт оба.
  // Режим отказа: нарезка по currentTime даёт видимый рывок на стыке или
  // грызёт батарею на слабом телефоне → выключить и вернуться к ровному лупу.
  // ON по умолчанию с SKIN-0 (2026-08-21) вместе с 'fab-video': тумблер в
  // Профиле и так жал оба сразу, дефолт просто перестал это прятать.
  // Kill switch on device: Flags.setFlag('panda-moods', false)
  'panda-moods': true,

  // USAGE-STATS: счётчик живых установок (js/usage.js). ON поднимает
  // /_vercel/insights/script.js и шлёт ровно три события — app_open,
  // workout_completed, coach_message — без содержимого сообщений, весов и
  // идентификаторов (белый список полей в SCHEMA). Поверх флага стоят ещё
  // четверо ворот: DNT/GPC браузера, самоисключение автора, тумблер в
  // «Приватности» и прод-хост. Дефолт ON (LAUNCH-4): на проде скрипт уже
  // 200. Kill switch on device: Flags.setFlag('usage-stats', false)
  'usage-stats': true,

  // ISL-PROFILE: Dynamic Island layout profiles. ON exposes the profile
  // system (Minimal-DHL default + Apple legacy), chosen in Island Settings
  // and persisted in island-profile.store.js. Kill switch → island reverts
  // to the proven Apple-2-state path: Flags.setFlag('island-profiles', false)
  'island-profiles': true,

  // CORE-S / photo: on the P.A.N.D.A. Core screen (js/intel.view.js) the
  // «ГЕНЕРАЦИЯ» card and the attach-photo path (camera button, file input,
  // preview) are hidden. Both are half-built: «ГЕНЕРАЦИЯ» only focuses the
  // input, and the Vision path sends every photo as image/png (Anthropic
  // silently drops it), with no client-side downscale — a phone photo 413s.
  // Code stays next to the flag (Strangler-Fig), the server Vision branch in
  // lib/aiOrchestrator.js is untouched. Avatar upload (athlete-photo) is a
  // different thing and never reads this flag.
  // Default OFF until Vision is finished (correct mime + resize).
  // Try on device: Flags.setFlag('core-photo-generate', true)
  'core-photo-generate': false,

  // CORE-02 (макет P.A.N.D.A., сценарий 02): на экране Core виджет готовности
  // (индекс · четыре слагаемых · ЦНС) сворачивается в одну полосу 64 px —
  // «84 · Хорошо» + «ЦНС 26%». Тап раскрывает шкалы ПОВЕРХ ленты (absolute,
  // transform/opacity), поток не сдвигается. Числа — те же fetchReadiness().
  // Легаси-виджет _buildReadinessWidget остаётся рядом. Дефолт OFF до Gio.
  // Try on device: Flags.setFlag('core-ready-strip', true)
  'core-ready-strip': false,

  // FRAME-1: замер кадров в рантайме (js/shared/frame-meter.js) — p95 кадра,
  // % пропусков, long tasks > 50 мс, экспорт JSON. Debug-инструмент для
  // motion-карточек; на пользователей не влияет, пока OFF (дефолт).
  // Включить на телефоне: Flags.setFlag('frame-meter', true) и перезагрузить.
  'frame-meter': false,

  // PERF-9c (дефолт ON с 1.27.252): на первом визите (онбординг) остров и FAB панды (dynamic-island
  // .js/.css, claude.view.js + panda-mood.js, claude.css) грузятся после
  // первого кадра онбординга, а не параллельно ему — канал до LCP отдан
  // onboarding.js. Возвращающийся пользователь — без изменений (гейт снят
  // сразу после needsOnboarding). Режим отказа: остров/FAB не появились
  // после онбординга → выключить. Flags.setFlag('onboarding-defer-chrome', false)
  'onboarding-defer-chrome': true,

  // PERF-9d (дефолт ON с 1.27.255): на первом визите Athlete Room (athlete-room.js + 7 транзитивов +
  // integrity.js, ≈31 KiB gz) и счётчик установок usage.js (≈6 KiB) грузятся
  // после LCP онбординга тем же гейтом, что PERF-9c, — канал до LCP отдан
  // onboarding.js. Возвращающийся — без изменений (гейт снят сразу после
  // needsOnboarding). Режим отказа: нет аватара в шапке после онбординга →
  // выключить. Flags.setFlag('onboarding-defer-room', false) и перезагрузить.
  'onboarding-defer-room': true,

  // LOG-SEC-1: секционный режим сет-логгера (js/workout.view/sections.js).
  // На экране активной тренировки открыта одна секция (блок плана), в ней
  // развёрнуто одно упражнение; закрытые и начатые — строкой с прогрессом,
  // следующая — строкой «Дальше». Закрыл последнее упражнение секции — через
  // 0,5 с открывается следующая. OFF — как после #488: все секции видны,
  // раскрыто одно упражнение. Дефолт ON по карточке LOG-SEC-1.
  // Kill switch on device: Flags.setFlag('logger-sections', false)
  'logger-sections': true,

  // SW-CACHE: на тёплом старте SW отдаёт JS/CSS/HTML из CACHE_NAME без сети
  // (зал, слабый Wi-Fi). Цена — обновление доезжает на запуск позже. Флаг
  // постится в SW из js/app.js; на localhost SW всегда network-first.
  // Default OFF до поля Gio. Kill switch: Flags.setFlag('sw-cache-first', false)
  'sw-cache-first': false,

  // BOOT-1 «Контент»: карточки Home входят одной лесенкой на --stagger-i
  // (пружина, шаг 48 мс, гейдж строго после заголовка), а числа трёх чипов
  // докручиваются барабаном только в изменившихся разрядах (js/shared/
  // digit-roll.js, база — localStorage 'ap-dash-seen'). OFF — как на проде:
  // DESIGN-3 в css/dashboard.css и числа появляются готовыми.
  // Читается в dashboard.js после данных, к этому моменту модуль загружен.
  // ON с 1.27.327 (решение Gio 27.12). Kill switch: Flags.setFlag('boot-cascade', false)
  'boot-cascade': true,
  // WSET-1: тоннаж, объём и значки — только рабочие подходы силовых упражнений
  // (js/shared/working-sets.js): подводящие и пресс/поясница вне счёта.
  // Пересчёт на чтении в js/db/workouts.js, записи в IDB не меняются.
  // Default OFF до поля Gio. Kill switch: Flags.setFlag('working-sets', false)
  'working-sets': false,
  // WSET-2: достижения комнаты атлета — значки-лестницы с прогрессом до
  // следующей ступени (js/shared/badge-ladders.js) вместо плоской сетки.
  // Легаси-сетка ACHIEVEMENTS остаётся под флагом OFF.
  // ON с 1.27.327 (решение Gio 27.12). Kill switch: Flags.setFlag('badge-ladders', false)
  'badge-ladders': true,
  // HOME-1: «Серия N нед.» на Главной — подряд засчитанные недели (≥ max(норма
  // плана, 2) тренировок, ISO пн–вс по местному времени) вместо дней подряд,
  // которые при 3 тренировках в неделю всегда 0-1. Полоса 7 дней не меняется.
  // ON с 1.27.327 (решение Gio 27.12); тумблер в Лаборатории. Kill switch: Flags.setFlag('streak-weeks', false)
  'streak-weeks': true,
  // HOME-2 вариант A (выбор Gio 14.10): Главная — только «Сегодня» (день плана,
  // до 2 упражнений с весом и шагом), «Эта неделя» с серией и кнопка «Начать».
  // Остальные блоки в разметке, спрятаны классом home-feed-a на #s-home.
  // ON с 1.27.257 (вердикт Gio 05.12 после проверки); тумблер в Лаборатории остаётся.
  // Kill switch: Flags.setFlag('home-feed-a', false) — вернёт легаси-Главную.
  'home-feed-a': true,
  // FIELD-7 (вариант A из FIELD-4, выбор Gio 12.10): в компактной паузе под
  // «далее: X» вторая строка — вес и повторы сета, к которому вернёшься
  // («24 кг × 10», js/shared/rest-next-set.js). Секунд нет: время несут полоса
  // и цвет. Строка берётся на старте отдыха, барабан во время паузы её не меняет.
  // Default OFF до поля Gio; тумблер в Лаборатории. Kill switch: Flags.setFlag('rest-next-set', false)
  'rest-next-set': false,
  // REST-COUNT (вариант A, выбор Gio 02.11): в компактной паузе остров во всю
  // колонку — крупный отсчёт «1:48», «Подход N/M», «упражнение · вес × повт» и
  // крупный пропуск. Разворачивает ISL-REDESIGN (8ff970a0, цифру убрали 06.07).
  // Строку «60 × 8» забирает себе — при rest-next-set ON она не двоится.
  // ON с 1.27.327 (решение Gio 27.12); тумблер в Лаборатории. Kill switch: Flags.setFlag('rest-island-count', false)
  'rest-island-count': true,
  // UNDO-2: «Пропустить отдых» оставляет тост «Вернуть» на 4 с — промах потным
  // пальцем больше не теряет отдых. Возврат ведёт отсчёт к прежнему концу.
  // ON с 1.27.327 (решение Gio 27.12); тумблер в Лаборатории. Kill switch: Flags.setFlag('rest-skip-undo', false)
  'rest-skip-undo': true,
  // REST-FULL: тап по острову в отдыхе — полноэкранный отсчёт (js/shared/rest-full.js).
  // ON с 1.27.327 (решение Gio 27.12); тумблер в Лаборатории. Kill switch: Flags.setFlag('rest-fullscreen', false)
  'rest-fullscreen': true,
  // REST-FULL: экран открывается сам на старте отдыха, только вместе с rest-fullscreen. Default OFF.
  'rest-fullscreen-auto': false,
  // REST-FULL v2: FLIP-морф из Острова, дыхание 4-2-6, velocity fling, +15 kick и колонка 412px.
  // Только вместе с rest-fullscreen. Default OFF до поля Gio. Kill switch: Flags.setFlag('rest-fullscreen-v2', false)
  'rest-fullscreen-v2': false,
  // «Счёт», вариант A: панда над счётом и деления бамбука (js/workout.view/ledger-duel.js).
  // Только вместе с panda-moods. Default OFF до поля Gio. Kill switch: Flags.setFlag('summ-ledger-duel', false)
  'summ-ledger-duel': false,
  // UX-1c (аудит 14.11, №3): вес, поставленный барабаном, протягивается вниз по подряд
  // идущим незакрытым подходам, которых рука не касалась (js/workout.view/weight-fill.js).
  // Default OFF до поля Gio. Kill switch: Flags.setFlag('weight-fill', false)
  'weight-fill': false,
  // HOME-3 (вердикт Gio 14.10, «12 с»): в карточке «Сегодня» (home-feed-a) — материя:
  // пыль и ленты от правого верхнего угла, сталь --c-chrome (js/shared/home-matter.js).
  // 12 с после входа на Главную, затем 1 с в нейтраль и замереть. Без home-feed-a
  // карточки нет — флаг молчит. ON с 1.27.327 (решение Gio 27.12); тумблер в Лаборатории.
  // Kill switch: Flags.setFlag('home-matter', false)
  'home-matter': true,
  // FIELD-6 (вариант A, выбор Gio 24.10): чек-лист снарядов в карточке «Тренировка»
  // Профиля. Выключенный вид снаряда не попадает в модалки выбора и замены
  // упражнения; коуч получает «gym, no …» (js/shared/gym-equipment.js). История и
  // сохранённые планы не переписываются. OFF — чек-листа нет, отсева нет, коуч видит 'gym'.
  // ON с 1.27.327 (решение Gio 27.12); тумблер в Лаборатории. Kill switch: Flags.setFlag('gym-equipment', false)
  'gym-equipment': true,
  // DATA-2 хвост: «Убрать дубли» сравнивает состав сессии (упражнения, подходы,
  // тоннаж) и id импорта `imp-...`, а не только timestamp+type: 22 разные сессии
  // импорта с одной датой больше не схлопываются в одну. Копии повторного импорта
  // без id по-прежнему убираются. Удаление мягкое, как и раньше. Без Лаборатории:
  // это починка потери данных, а не вид: тумблер умел бы только вернуть стирание.
  // ON с LAB-2 (Gio 06.11): легаси-ключ стирал 21 из 22 сессий импорта. OFF — легаси побитно.
  // Kill switch: Flags.setFlag('dedupe-content', false)
  'dedupe-content': true,
  // 2.1: история тренировок читается из IDB один раз до следующей записи (js/db/workouts.js).
  // Без Лаборатории: вида не меняет, это аварийный рубильник. OFF — чтение базы на каждый вызов.
  // Kill switch: Flags.setFlag('workouts-cache', false)
  'workouts-cache': true,

  // PLATE-2: тап по грифу в калькуляторе блинов — пружинный отскок (Spring, только
  // transform) + мягкое вибро через Haptic Gate. Логика расчёта не затронута.
  // Default ON с 22.12 (поле Gio); тумблер в Лаборатории (LAB-2). Kill switch: Flags.setFlag('plate-toy', false)
  'plate-toy': true,
  // DATA-1: реестр упражнений (js/shared/exercise-registry.js, таблица семейств Gio 01.11).
  // ON: lift-map и exercise-identity узнают движение по реестру — гантели и тренажёр не
  // считаются жимом штанги, «жим лежа»/«жим штанги стоя» распознаны, расколы имён склеены
  // на чтении. Записи в IDB не меняются. OFF — прежние регэкспы и SAME_MOVEMENT побитно.
  // ON с 1.27.328 (решение Gio 30.12); тумблер в Лаборатории (LAB-2). Kill switch: Flags.setFlag('exercise-registry', false)
  'exercise-registry': true,
  // DATA-2: «Мой максимум», 1RM и стаж из истории (js/shared/exercise-records.js). ON: паспорт
  // профиля и Athlete Room берут 1RM из тренировок (большее из истории и ORM-стора), а стаж —
  // от первой тренировки вместо profile.experienceYears. Стор ORM и IDB не меняются.
  // OFF — прежнее: 1RM из стора, стаж из онбординга. ON с 1.27.328 (решение Gio 30.12); тумблер в Лаборатории (LAB-2).
  // Kill switch: Flags.setFlag('history-records', false)
  'history-records': true,
  // DATA-3: карточки Stats по семействам реестра (js/shared/family-curves.js). ON: вместо
  // «топ-6 по числу сессий» — по карточке на семейство, свежие движения впереди (жим ногами
  // и штанга не тонут за тренажёрами импорта); «Мой максимум» (вес × повторы) первой строкой,
  // 1ПМ мелко в конце, вариант виден подписью. IDB и формулы не меняются. OFF — прежние карточки побитно.
  // ON с 1.27.328 (решение Gio 30.12); тумблер в Лаборатории (LAB-2). Kill switch: Flags.setFlag('stats-families', false)
  'stats-families': true,
  // DATA-4 (выбор Gio 07.11: поиск B, радар A): мышцы в поиске упражнений и в радаре Профиля.
  // ON: в пикере под категорией раскрываются подчипы мышц (Push → Грудь/Плечи/Трицепс), у
  // карточки — лейблы семейства и мышц в тоне PPL (js/workout.view/picker-muscles.js); оси
  // радара силы тапаются и открывают карточку оси: «Мой максимум», 1ПМ, уровень, мышцы, «График»
  // (js/profile.view/radar-axis-card.js). IDB, выбор myMax и второй пикер (замена) не меняются.
  // OFF — пикер и радар побитно прежние. Default ON с 22.12 (поле Gio); тумблер в Лаборатории.
  // Kill switch: Flags.setFlag('muscles-ui', false)
  'muscles-ui': true,
  // SWAP-1 (выбор Gio 07.11, вариант A мокапа): быстрая замена упражнения на аналог в карточке
  // сет-логгера. ON: под названием полоса сегментов `Bench | Incline | Machine` (только если у
  // упражнения есть аналог, js/shared/swap-groups.js), тап = swapExercise: невыполненные подходы
  // берут последний рабочий вес НОВОГО из истории (нет истории — пусто), выполненные остаются за
  // исходным; след «было N» + «Вернуть»; блины только у штанги. OFF — карточка побитно прежняя,
  // старая замена (⋮ → «Заменить») не меняется. Default OFF до поля Gio; тумблер в Лаборатории.
  // Kill switch: Flags.setFlag('swap-quick', false)
  'swap-quick': false,
  // HINT-1 (выбор Gio 15.11, вариант A): подсказка «какой тренажёр и движение» — полоса с
  // силуэтом мышц в раскрытой карточке + шторка «Техника» и пункт в меню ⋮
  // (js/workout.view/exercise-hint.js). Default ON с 22.12 (поле Gio). Kill switch: Flags.setFlag('exercise-hint', false)
  'exercise-hint': true,
  // CORE-03 (макет P.A.N.D.A., сценарий 03): на экране Core пилюля статуса уходит из
  // потока — журнал потока открывается листом из иконки в шапке, а быстрые модули
  // (Сводка/Анализ/Биометрия) закреплены над композером в зоне большого пальца и не
  // уезжают при переписке (js/intel.view.js). OFF — пилюля лога и сетка модулей в ленте
  // побитно прежние. Default OFF до поля Gio. Включить: Flags.setFlag('core-composer-dock', true)
  'core-composer-dock': false,
  // CORE-06 (макет P.A.N.D.A., сценарий 06): Core без ИИ. ON: вместо плашки с замком «ИИ выключен»
  // и «НЕТ КЛЮЧА» в шапке — карточка «На устройстве · 0 ₽» (js/intel.on-device.js): что считается на
  // телефоне, нагрузка по мышцам за 72 ч, «Биометрия без ИИ», тихая дверь «Подключить ключ».
  // Сети нет. OFF — шапка и плашка побитно прежние. Default OFF до поля Gio.
  // Kill switch: Flags.setFlag('core-on-device', false)
  'core-on-device': false,
  // AVA-1 (выбор Gio 16.11, вариант A макета): аватар — круг в кольце бренд-градиента
  // (accent → secondary) с тёмным зазором на трёх поверхностях: шапка, комната атлета, hero
  // профиля (+ кнопка-карандаш, свечение тир-пилюли). Цвет кольца — id токена в 'avatar-ring'
  // (profile.store.js), выбор из 4 бренд-цветов вместо ряда «Цвет рамки». OFF — аватар и
  // легаси-ключи avatar-color/avatar-frame побитно прежние. Default ON с 22.11 (решение Gio).
  // Kill switch: Flags.setFlag('avatar-ring', false)
  'avatar-ring': true,
  // ANL-A3 (вариант B, решение Gio 22.11): график «Прогресс объёма» по календарным неделям
  // пн–вс вместо скользящих 7 дней от «сейчас». Нейтральный столбец (--c-text-2), лучшая
  // полная неделя ярче, текущая — штриховкой и в лучшую/норму не входит; бейдж
  // «<лучшая> · норма <среднее 4 полных>»; подписи оси через одну; перерисовка на тему,
  // ширину и правку дня в календаре. OFF — легаси-столбцы PPL побитно прежние.
  // ON с 1.27.328 (решение Gio 30.12). Kill switch: Flags.setFlag('weekly-calendar', false)
  'weekly-calendar': true,
  // UX-2h (решение Gio 15.12: 1A 2A 3A): окно 1/3/6/12 мес — сегмент над графиком объёма и
  // в листе индекса силы, общее состояние (localStorage `stats-range-months`, дефолт 3).
  // Объём: календарные недели для 1/3 мес, месяцы для 6/12; индекс: тот же шаг, 100 в начале
  // окна. Период шапки (неделя/месяц/свой) не трогает. ON рисует новый график и при
  // weekly-calendar OFF. OFF — побитно прежнее. ON с 1.27.328 (решение Gio 30.12).
  // Kill switch: Flags.setFlag('stats-range', false)
  'stats-range': true,
  // LUMEN-1: ленивый 2.5D WebGL2-движок подсветки мышц (21 зона, pre-baked WebP+SDF,
  // on-demand rAF, свайп Front/Back, 3D/Силуэт, фолбэк на SVG body-map.js) в шторке
  // «Техника» (HINT-1) и в карте восстановления 72 ч Core (CORE-06). OFF — легаси побитно.
  // ON с 1.27.262, поле Gio S23 Ultra 06.12 пройдено. Kill switch: Flags.setFlag('muscle-lumen', false)
  'muscle-lumen': true,
  // UX-2f + SHEET-DRAG: нижние листы на shared/sheet.js закрываются свайпом вниз за
  // ручку/шапку и за содержимое, прокрученное в самый верх (80 px или бросок), и тапом
  // по фону — тем же close(), что и «назад». Листы с вводом и решениями (confirm,
  // plan-editor, summary, body-stats, ai-consent) подключены с gestures:false.
  // OFF — ручка декоративна, как раньше.
  // Default ON с 13.12 (решение Gio). Kill switch: Flags.setFlag('sheet-gestures', false)
  'sheet-gestures': true,
  // PRIV-3: «Сохранить копию» просит пароль и шифрует файл; копия без пароля — ссылкой.
  // Чтение зашифрованного файла работает при любом значении флага.
  // Kill switch: Flags.setFlag('backup-lock', false)
  'backup-lock': false,
  // ANL-HERO (Мокап 1 v2 из mockups-v2.html): премиальная шапка вкладки Stats —
  // степпер периода + быстрый переход к календарю, скульптурный Hero KPI с дельтой к
  // прошлому периоду, скользящий сегмент Все/Push/Pull/Legs на пружине, monotoneCubic
  // график сессий с интерактивным скрабом и топ-3 ключевых движения (js/analytics.hero-header.js).
  // OFF — шапка и чипы Stats побитно прежние, модуль не грузится. ON с 1.27.328 (решение Gio 30.12).
  // Kill switch: Flags.setFlag('stats-premium-header', false)
  'stats-premium-header': true,
  // ANL-CAL-SHEET: календарь Stats свёрнут — иконка в шапке открывает сетку в нижнем
  // листе (js/analytics.calendar.js). OFF — карточка календаря на экране, как раньше.
  // ON с 1.27.309 (решение Gio 27.12). Kill switch: Flags.setFlag('cal-sheet', false)
  'cal-sheet': true,
  // PANDA-RIG-FAB: 2.5D-риг глаз, век, носа и усов в FAB (js/shared/panda-rig.js)
  // с idle-саккадами влево-вправо, морганием и WebGL-микродвижением (fallback Canvas 2D).
  // При panda-renderer === 'auto' перекрывает видео-маскота; OFF — легаси побитно.
  // Default ON (P.A.N.D.A. Core AIR x2). Kill switch в Лаборатории: Flags.setFlag('panda-rig-fab', false)
  'panda-rig-fab': true,
  // PANDA-RIVE: Rive-панда в FAB, P.A.N.D.A. Core и на пустом главном (js/shared/panda-rive.js).
  'panda-rive': false,
  // PROF-S1: спокойные настройки (вариант A), язык и единицы листом выбора.
  // ON с 1.27.309 (решение Gio 27.12). Kill switch: Flags.setFlag('settings-calm', false)
  'settings-calm': true,
  // OB-LANG-SEG (UX-2o, вариант A — решение Gio 15.12): переключатель языка в онбординге
  // становится нейтральным сегментом, как период графика на Главной (.dash-vol-seg):
  // активная — стекло --c-chrome-t + hairline --c-border-h, без зелёного Push.
  // OFF — прежние ячейки с зелёной заливкой.
  // ON с 1.27.309 (решение Gio 27.12). Kill switch: Flags.setFlag('ob-lang-seg', false)
  'ob-lang-seg': true,
  // UX-2i (решение Gio 15.12: 1A 2A 3A): карточка «Время в зале» под «Прогрессом объёма» на Stats —
  // «за тренировку» и «в неделю», столбцы часов по корзинам окна; окно и сегмент общие со
  // `stats-range`. duration 0/не число и > 4 ч никуда не входят, счёт в подписи. Чип «Ср. время»
  // и Профиль не трогает. OFF — побитно прежний Stats. ON с 1.27.328 (решение Gio 30.12).
  // Kill switch: Flags.setFlag('gym-time', false)
  'gym-time': true,
  // UX-ISL-C: logo yields the center to the island (css/dynamic-island.css).
  // ON с 1.27.309 (решение Gio 27.12). Kill switch: Flags.setFlag('header-island-safe', false)
  'header-island-safe': true,
  // ISL-CARD-B (решение Gio 21.12, вариант B по мокапу): раскрытый остров без дорожки из 4 точек,
  // чёрная компактная карточка с обводкой цвета тренировки: имя и «далее». Переход к блоку тапом
  // по точке пропадает. Свёрнутая пилюля не меняется. Default OFF до поля Gio.
  // Kill switch: Flags.setFlag('island-card-b', false)
  'island-card-b': false,
  // ISL-SLOT-A (Gio 28.12): на тренировке от логотипа только значок, часы шапки скрыты,
  // капсула minimal по центру, имя в одну строку, счётчик подходов только в раскрытом.
  // Default OFF до поля Gio. Kill switch: Flags.setFlag('island-slot-a', false)
  'island-slot-a': false,
  // HINT-2 (решение Gio 16.12, по референсу трекеров): к имени на карточке тренировки —
  // «(снаряд[, способ])»: «Hammer Curl (Dumbbells)», «Молотковые сгибания (гантели)».
  // Только отображение, ex.name/история не трогаются; снаряд, уже видный в имени, не дублируется.
  // ON с 1.27.309 (решение Gio 27.12). Kill switch: Flags.setFlag('exercise-eq-name', false)
  'exercise-eq-name': true,
  // MUSCLE-BADGE (вариант A — решение Gio 16.12): бейдж мышцы на карточке тренировки —
  // локализованная мышца («Грудь», «Quads») в тоне PPL-семейства, пилюля как .ex-lbl-fam.
  // Неизвестная мышца бейджа не получает и без флага. OFF — прежний серый ключ заглавными.
  // ON с 1.27.309 (решение Gio 27.12). Kill switch: Flags.setFlag('muscle-badge-ds', false)
  'muscle-badge-ds': true,
  // ROOM-JOURNAL (вариант A — решение Gio 17.12): во вкладке «Профиль» Athlete Room строка
  // «Журнал тренировок» со счётчиком и датой последней записи; тап — экран s-journal.
  // Причина: home-feed-a прячет «Недавние → Все», журнал остался только за днём календаря.
  // Легаси-входы не тронуты. ON с 1.27.309 (решение Gio 27.12). Kill switch: Flags.setFlag('room-journal', false)
  'room-journal': true,
  // PPL-CAPSULE (вариант A — решение Gio 17.12, по референсу Live Activity): гейдж PPL
  // на Главной и в Stats — толстые капсулы со скруглением и иконкой внутри; лидер в цвете
  // со свечением, остальные приглушены; разрыв лидера со вторым < 5 п.п. — «Баланс ровный»,
  // без приглушения. Легенда с % та же. OFF — прежний полудонат побитно.
  // ON с 1.27.309 (решение Gio 27.12). Kill switch: Flags.setFlag('ppl-capsule', false)
  'ppl-capsule': true,
  // CMD-PILL: композер и поиск упражнений пилюлей с ореолом.
  // ON с 1.27.309 (решение Gio 27.12). Kill switch: Flags.setFlag('cmd-pill', false)
  'cmd-pill': true,
  // Clean-UI: «Локальный разбор» при открытии — тумблер в Настройках (ИИ). Не лаб.
  'core-local-insights': false,
  // Clean-UI: плашка локального режима — чип <details>.
  // ON с 1.27.309 (решение Gio 27.12). Kill switch: Flags.setFlag('core-local-chip', false)
  'core-local-chip': true,
  // Obsidian Steel A1–A5 UI rebrand (Cool Steel 90/8/2, floating Pill-Dock, A4 16px on Train).
  // Default OFF; toggled in Lab or Flags.setFlag('obsidian-steel-ui', true).
  'obsidian-steel-ui': false,
};

/** @param {string} name @returns {boolean} */
export function flag(name) {
  try {
    const ls = localStorage.getItem('ap-flag-' + name);
    if (ls === '1') return true;
    if (ls === '0') return false;
  } catch { /* SSR / private mode — fall through to default */ }
  return !!DEFAULTS[name];
}

/** @param {string} name @param {boolean} on */
export function setFlag(name, on) {
  try { localStorage.setItem('ap-flag-' + name, on ? '1' : '0'); } catch { /* ignore */ }
}

/** @returns {Record<string, boolean>} effective value of every known flag */
export function allFlags() {
  return Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, flag(k)]));
}

/**
 * LAB-1 — флаги, выведенные тумблерами в «Лабораторию» Профиля: полевой чек с
 * телефона, где консоли DevTools нет. Только то, что ждёт поля, плюс kill
 * switch, который может понадобиться посреди тренировки. `drum-*` сюда не идут
 * намеренно: в поле они обнуляли вес. Новый флаг на поле — одна строка здесь
 * и две строки словаря `lab.<имя>` / `lab.<имя>_sub`.
 */
export const LAB_FLAGS = Object.freeze([
  'passport-c-plus',
  'sw-cache-first',
  'boot-cascade',
  'logger-sections',
  'badge-ladders',
  'streak-weeks',
  'home-feed-a',
  'home-matter',
  'rest-next-set',
  'rest-island-count',
  'rest-skip-undo',
  'rest-fullscreen',
  'rest-fullscreen-auto',
  'rest-fullscreen-v2',
  'gym-equipment',
  'exercise-registry',
  'history-records',
  'stats-families',
  'plate-toy',
  'muscles-ui',
  'swap-quick',
  'exercise-hint',
  'avatar-ring',
  'weekly-calendar',
  'stats-range',
  'muscle-lumen',
  'core-ready-strip',
  'core-composer-dock',
  'core-on-device',
  'sheet-gestures',
  'stats-premium-header',
  'cal-sheet',
  'panda-rig-fab',
  'panda-rive',
  'settings-calm',
  'ob-lang-seg',
  'gym-time',
  'working-sets',
  'header-island-safe',
  'island-card-b',
  'island-slot-a',
  'exercise-eq-name',
  'muscle-badge-ds',
  'room-journal',
  'ppl-capsule',
  'cmd-pill',
  'core-local-chip',
  'backup-lock',
  'summ-ledger-duel',
  'obsidian-steel-ui',
]);

/**
 * Многовариантные флаги (A/B/C/D): каждый ключ объявляет дефолт и строгий
 * белый список допустимых значений. Неизвестные значения в `localStorage` или
 * в `setLabVariant` отвергаются — всегда возвращается дефолт.
 */
export const VARIANT_DEFAULTS = Object.freeze({
  // Единый переключатель рендера маскота P.A.N.D.A. в FAB.
  // 'auto' сохраняет прежнее поведение булевых флагов fab-video + panda-moods.
  'panda-renderer': Object.freeze({
    default: 'auto',
    options: Object.freeze(['auto', 'svg', 'video-linear', 'video-moods', 'video-atlas', 'rive']),
  }),
});

/** @param {string} name @returns {string} */
export function variant(name) {
  const spec = VARIANT_DEFAULTS[name];
  if (!spec) return '';
  try {
    const ls = localStorage.getItem('ap-var-' + name);
    if (ls !== null && spec.options.includes(ls)) return ls;
  } catch { /* SSR / private mode — fall through to default */ }
  return spec.default;
}

/** @param {string} name @returns {boolean} */
export function isVariantOverridden(name) {
  const spec = VARIANT_DEFAULTS[name];
  if (!spec) return false;
  try {
    const ls = localStorage.getItem('ap-var-' + name);
    return ls !== null && spec.options.includes(ls);
  } catch {
    return false;
  }
}

/**
 * Переключатель многовариантного флага Лаборатории. Значение, совпавшее с
 * дефолтом, удаляет ключ `ap-var-<name>`, чтобы override не залипал навсегда.
 * Неизвестное имя или значение вне `options` игнорируются.
 * @param {string} name
 * @param {string} val
 * @returns {boolean}
 */
export function setLabVariant(name, val) {
  const spec = VARIANT_DEFAULTS[name];
  if (!spec || !spec.options.includes(val)) return false;
  try {
    if (val === spec.default) localStorage.removeItem('ap-var-' + name);
    else localStorage.setItem('ap-var-' + name, val);
    return true;
  } catch {
    return false;
  }
}

/** @returns {Record<string, string>} effective value of every known variant */
export function allVariants() {
  return Object.fromEntries(Object.keys(VARIANT_DEFAULTS).map((k) => [k, variant(k)]));
}

/**
 * Сбросить все локальные override булевых флагов (`ap-flag-*`) и вариантов
 * (`ap-var-*`) обратно к дефолтам релиза (Safe Mode).
 * @returns {number} количество снятых ключей
 */
export function resetAllFlags() {
  let cleared = 0;
  try {
    const keys = new Set([
      ...Object.keys(DEFAULTS).map((k) => 'ap-flag-' + k),
      ...Object.keys(VARIANT_DEFAULTS).map((k) => 'ap-var-' + k),
    ]);
    if (typeof localStorage.length === 'number' && typeof localStorage.key === 'function') {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('ap-flag-') || k.startsWith('ap-var-'))) keys.add(k);
      }
    }
    for (const k of keys) {
      if (localStorage.getItem(k) !== null) cleared++;
      localStorage.removeItem(k);
    }
  } catch { /* SSR / private mode */ }
  return cleared;
}

/**
 * Safe Mode на старте: `?flags=reset` очищает все локальные флаги и варианты
 * до того, как экраны успеют прочитать их, и убирает параметр из адресной строки.
 * @param {string} [search]
 * @param {(nextSearch: string) => void} [onClean]
 * @returns {boolean} true, если сработал сброс
 */
export function applySafeModeUrl(search, onClean) {
  try {
    const raw =
      search !== undefined ? search : typeof location !== 'undefined' ? location.search : '';
    if (!raw || !raw.includes('flags=reset')) return false;
    const params = new URLSearchParams(raw);
    if (params.get('flags') !== 'reset') return false;
    resetAllFlags();
    params.delete('flags');
    const rest = params.toString();
    const nextSearch = rest ? '?' + rest : '';
    if (typeof onClean === 'function') {
      onClean(nextSearch);
    } else if (
      typeof history !== 'undefined' &&
      typeof history.replaceState === 'function' &&
      typeof location !== 'undefined'
    ) {
      history.replaceState(null, '', `${location.pathname}${nextSearch}${location.hash || ''}`);
    }
    return true;
  } catch {
    return false;
  }
}

/** @param {string} name @returns {boolean} есть ли на устройстве своё значение поверх дефолта */
export function isOverridden(name) {
  try {
    return localStorage.getItem('ap-flag-' + name) !== null;
  } catch {
    return false;
  }
}

/**
 * Тумблер Лаборатории. Значение, совпавшее с дефолтом, снимает override, а не
 * пишет '0'/'1': иначе выключенный однажды флаг пережил бы релиз, в котором
 * дефолт стал ON, и устройство навсегда осталось бы на старом пути.
 * @param {string} name @param {boolean} on
 */
export function setLabFlag(name, on) {
  try {
    if (on === !!DEFAULTS[name]) localStorage.removeItem('ap-flag-' + name);
    else localStorage.setItem('ap-flag-' + name, on ? '1' : '0');
  } catch { /* private mode — тумблер просто не сохранится */ }
}

if (typeof location !== 'undefined') applySafeModeUrl();

// Console handle for live toggling during testing.
if (typeof window !== 'undefined') {
  window.Flags = { flag, setFlag, allFlags, variant, setLabVariant, allVariants, resetAllFlags };
}
