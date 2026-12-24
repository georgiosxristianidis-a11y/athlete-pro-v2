// @ts-check
/**
 * Словарный спутник экрана Лаборатории (Профиль → Лаборатория).
 *
 * Вынесен из `js/locale.store.js`, чтобы:
 *  1) не пробивать потолок `file-size-ratchet` на основном словаре и не ломать
 *     15 текстовых тестов, парсящих `locale.store.js`;
 *  2) не добавлять ни байта в boot-граф (модуль грузится только вместе с
 *     Профилем / Лабораторией).
 *
 * Все три языка (`en`, `ru`, `el`) лежат здесь с полным паритетом ключей.
 */
import { getLang, t } from './locale.store.js';

/** @type {Record<'en'|'ru'|'el', Record<string, string>>} */
export const LAB_DICT = {
  en: {
    'lab.core-ready-strip': 'Core: compact readiness strip',
    'lab.core-ready-strip_sub': 'Collapses readiness into a 64px strip; tap opens gauges over the feed',
    'lab.core-composer-dock': 'Core: thumb dock above composer',
    'lab.core-composer-dock_sub': 'Pins quick modules above the input and moves stream log to the header',
    'lab.core-on-device': 'Core: calm on-device mode',
    'lab.core-on-device_sub': 'Replaces the locked-AI banner with a 0-cost on-device summary card',
    'lab.sheet-gestures': 'Swipe to close sheets',
    'lab.sheet-gestures_sub': 'Swipe the exercise menu down by its handle or title, or tap outside it, to close',
    'lab.backup-lock': 'Backup with password',
    'lab.backup-lock_sub': 'Save asks for a password and encrypts the file; plain JSON stays as a link',
    'lab.stats-range': 'Stats: chart range 1/3/6/12 mo',
    'lab.stats-range_sub': 'One switch for the volume chart and the strength index sheet',
    'lab.cal-sheet': 'Stats: calendar in a sheet',
    'lab.cal-sheet_sub': 'Calendar collapses into a header icon; month grid opens in a bottom sheet',
    'lab.stats-premium-header': 'Stats: premium header & scrub',
    'lab.stats-premium-header_sub': 'Period stepper, Hero KPI with delta, PPL segmented spline scrub and top-3 key lifts',
    'lab.panda-rig-fab': 'Panda FAB: 2.5D rig',
    'lab.panda-rig-fab_sub': 'Interactive 2.5D eye gaze, blinking and micro-life warp (overrides Auto renderer)',
    'lab.panda_renderer': 'Panda FAB renderer',
    'lab.panda_renderer_sub': 'Switches the floating mascot engine live; Auto follows the toggles above',
    'lab.panda_renderer_auto': 'Auto',
    'lab.panda_renderer_svg': 'SVG',
    'lab.panda_renderer_video_linear': 'Video',
    'lab.panda_renderer_video_moods': 'Moods',
    'lab.panda_renderer_video_atlas': 'Atlas',
    'lab.reset_title': 'Reset all flags (Safe Mode)',
    'lab.reset_sub': 'Clears every flag and variant override back to release defaults. Also works via ?flags=reset',
    'lab.reset_btn': 'Reset all flags',
    'lab.reset_done': 'All flags reset to defaults',
    'lab.settings-calm': 'Calm settings',
    'lab.settings-calm_sub': 'Neutral icons; language and units open a sheet',
    'lab.ob-lang-seg': 'Onboarding: neutral language switch',
    'lab.ob-lang-seg_sub': 'EN / RU / ΕΛ as a calm segment like the Home chart period, no green fill',
    'lab.gym-time': 'Stats: time in the gym',
    'lab.gym-time_sub': 'Card under volume progress: per workout and per week, hours by range; over 4 h not counted',
    'lab.header-island-safe': 'Header: island in the center',
    'lab.header-island-safe_sub': 'Logo yields the center to the island; on narrow screens the name wraps to two lines',
    'lab.exercise-eq-name': 'Workout: equipment in the name',
    'lab.exercise-eq-name_sub': 'Hammer Curl (Dumbbells), Bicep Curl (Barbell) — look-alike moves apart',
    'lab.muscle-badge-ds': 'Workout: muscle badge',
    'lab.muscle-badge-ds_sub': 'Chest, Quads — in the Push/Pull/Legs colour instead of a grey CAPS key',
    'lab.room-journal': 'Athlete room: journal row',
    'lab.room-journal_sub': 'Workout log row in the Profile tab: count, last date, tap opens the journal',
    'lab.ppl-capsule': 'PPL balance: capsules',
    'lab.ppl-capsule_sub': 'Rounded segments with icons; the leader glows, the rest dim; under 5 pp gap — even balance',
    'lab.cmd-pill': 'Assistant input: pill',
    'lab.cmd-pill_sub': 'Assistant and exercise search: black pill with a soft glow and an icon on the left; no square ring on focus',
    'lab.core-local-chip': 'Assistant: compact local-mode chip',
    'lab.core-local-chip_sub': 'The local-mode banner folds into a small chip; tap to expand it',
  },
  ru: {
    'lab.core-ready-strip': 'Core: полоса готовности',
    'lab.core-ready-strip_sub': 'Сворачивает виджет готовности в полосу 64 px; тап раскрывает шкалы поверх ленты',
    'lab.core-composer-dock': 'Core: док модулей над вводом',
    'lab.core-composer-dock_sub': 'Закрепляет быстрые модули под большой палец и убирает лог потока в шапку',
    'lab.core-on-device': 'Core: режим «На устройстве»',
    'lab.core-on-device_sub': 'Вместо плашки с замком показывает локальную карточку нагрузки и биометрии без ИИ',
    'lab.sheet-gestures': 'Закрытие листов свайпом',
    'lab.sheet-gestures_sub': 'Меню упражнения закрывается свайпом вниз за ручку или заголовок и тапом мимо',
    'lab.backup-lock': 'Копия с паролем',
    'lab.backup-lock_sub': 'Кнопка «Сохранить» просит пароль и шифрует файл; копия без пароля остаётся ссылкой',
    'lab.stats-range': 'Stats: окно графиков 1/3/6/12 мес',
    'lab.stats-range_sub': 'Один переключатель для графика объёма и листа индекса силы',
    'lab.cal-sheet': 'Stats: календарь в листе',
    'lab.cal-sheet_sub': 'Календарь свёрнут в иконку шапки, сетка месяца открывается нижним листом',
    'lab.stats-premium-header': 'Stats: премиальная шапка и скраб',
    'lab.stats-premium-header_sub': 'Степпер периода, Hero KPI с дельтой, скользящий PPL-сегмент, скраб графика и топ-3 движения',
    'lab.panda-rig-fab': 'Панда FAB: 2.5D-риг',
    'lab.panda-rig-fab_sub': 'Взгляд влево-вправо при бездействии, моргание и микродвижения (перекрывает авто-рендер)',
    'lab.panda_renderer': 'Рендер панды (FAB)',
    'lab.panda_renderer_sub': 'Переключает движок маскота на лету; «Авто» следует тумблерам выше',
    'lab.panda_renderer_auto': 'Авто',
    'lab.panda_renderer_svg': 'SVG',
    'lab.panda_renderer_video_linear': 'Видео',
    'lab.panda_renderer_video_moods': 'Мимика',
    'lab.panda_renderer_video_atlas': 'Атлас',
    'lab.reset_title': 'Сбросить все флаги (Safe Mode)',
    'lab.reset_sub': 'Возвращает все тумблеры и варианты к дефолтам релиза. Работает и по URL ?flags=reset',
    'lab.reset_btn': 'Сбросить все флаги',
    'lab.reset_done': 'Все флаги сброшены в дефолт',
    'lab.settings-calm': 'Спокойные настройки',
    'lab.settings-calm_sub': 'Нейтральные иконки; язык и единицы — листом выбора',
    'lab.ob-lang-seg': 'Онбординг: нейтральный выбор языка',
    'lab.ob-lang-seg_sub': 'EN / RU / ΕΛ спокойным сегментом, как период графика на Главной, без зелёной заливки',
    'lab.gym-time': 'Stats: время в зале',
    'lab.gym-time_sub': 'Карточка под объёмом: за тренировку и в неделю, часы по окну; дольше 4 ч не входят',
    'lab.header-island-safe': 'Шапка: остров по центру',
    'lab.header-island-safe_sub': 'Логотип не заходит под остров; на узких экранах название в две строки',
    'lab.exercise-eq-name': 'Тренировка: снаряд в имени',
    'lab.exercise-eq-name_sub': 'Молотковые сгибания (гантели) — похожие движения не путаются',
    'lab.muscle-badge-ds': 'Тренировка: бейдж мышцы',
    'lab.muscle-badge-ds_sub': 'Грудь, Квадрицепс — цветом Push/Pull/Legs вместо серого ключа заглавными',
    'lab.room-journal': 'Athlete Room: строка журнала',
    'lab.room-journal_sub': 'Во вкладке «Профиль»: число тренировок, дата последней, тап открывает журнал',
    'lab.ppl-capsule': 'Баланс PPL: капсулы',
    'lab.ppl-capsule_sub': 'Скруглённые сегменты с иконками; лидер светится, остальные приглушены; разрыв меньше 5 п.п. — баланс ровный',
    'lab.cmd-pill': 'Строка ассистента: пилюля',
    'lab.cmd-pill_sub': 'Ассистент и поиск упражнений: чёрная пилюля с мягким ореолом и иконкой слева; без квадратной рамки при фокусе',
    'lab.core-local-chip': 'Ассистент: компактный чип локального режима',
    'lab.core-local-chip_sub': 'Плашка локального режима сворачивается в маленький чип, раскрывается по тапу',
  },
  el: {
    'lab.core-ready-strip': 'Core: λωρίδα ετοιμότητας',
    'lab.core-ready-strip_sub': 'Συμπτύσσει την ετοιμότητα σε λωρίδα 64 px· το πάτημα ανοίγει τις μπάρες πάνω από τη ροή',
    'lab.core-composer-dock': 'Core: μπάρα πάνω από την εισαγωγή',
    'lab.core-composer-dock_sub': 'Καρφιτσώνει τις γρήγορες ενέργειες στον αντίχειρα και μετακινεί το log στην κεφαλίδα',
    'lab.core-on-device': 'Core: λειτουργία στη συσκευή',
    'lab.core-on-device_sub': 'Αντικαθιστά το μήνυμα κλειδώματος AI με τοπική κάρτα φόρτου και βιομετρίας',
    'lab.sheet-gestures': 'Κλείσιμο φύλλων με σάρωση',
    'lab.sheet-gestures_sub': 'Το μενού άσκησης κλείνει με σάρωση προς τα κάτω από τη λαβή ή τον τίτλο ή με πάτημα έξω από αυτό',
    'lab.backup-lock': 'Αντίγραφο με κωδικό',
    'lab.backup-lock_sub': 'Η αποθήκευση ζητά κωδικό και κρυπτογραφεί το αρχείο· το απλό JSON μένει ως σύνδεσμος',
    'lab.stats-range': 'Stats: εύρος γραφημάτων 1/3/6/12 μήν',
    'lab.stats-range_sub': 'Ένας διακόπτης για τον όγκο και τον δείκτη δύναμης',
    'lab.cal-sheet': 'Stats: ημερολόγιο σε φύλλο',
    'lab.cal-sheet_sub': 'Το ημερολόγιο γίνεται εικονίδιο και ανοίγει σε κάτω φύλλο',
    'lab.stats-premium-header': 'Stats: κεφαλίδα & scrub καμπύλης',
    'lab.stats-premium-header_sub': 'Επιλογέας περιόδου, Hero KPI με διαφορά, φίλτρο PPL με scrub και κορυφαίες 3 ασκήσεις',
    'lab.panda-rig-fab': 'Panda FAB: 2.5D rig',
    'lab.panda-rig-fab_sub': 'Ζωντανό βλέμμα αριστερά-δεξιά, βλεφάρισμα και μικροκινήσεις (υπερισχύει του Αυτόμ.)',
    'lab.panda_renderer': 'Μηχανή panda (FAB)',
    'lab.panda_renderer_sub': 'Αλλάζει ζωντανά την απόδοση του μασκότ· το «Αυτόματο» ακολουθεί τους διακόπτες',
    'lab.panda_renderer_auto': 'Αυτόμ.',
    'lab.panda_renderer_svg': 'SVG',
    'lab.panda_renderer_video_linear': 'Βίντεο',
    'lab.panda_renderer_video_moods': 'Μιμική',
    'lab.panda_renderer_video_atlas': 'Άτλας',
    'lab.reset_title': 'Επαναφορά όλων των σημαιών (Safe Mode)',
    'lab.reset_sub': 'Επαναφέρει όλες τις σημαίες και παραλλαγές στις προεπιλογές. Δουλεύει και με ?flags=reset',
    'lab.reset_btn': 'Επαναφορά σημαιών',
    'lab.reset_done': 'Όλες οι σημαίες επανήλθαν στις προεπιλογές',
    'lab.settings-calm': 'Ήρεμες ρυθμίσεις',
    'lab.settings-calm_sub': 'Ουδέτερα εικονίδια· γλώσσα και μονάδες σε φύλλο',
    'lab.ob-lang-seg': 'Onboarding: ουδέτερη επιλογή γλώσσας',
    'lab.ob-lang-seg_sub': 'EN / RU / ΕΛ ως ήρεμο τμήμα όπως η περίοδος γραφήματος στην Αρχική, χωρίς πράσινο',
    'lab.gym-time': 'Stats: χρόνος στο γυμναστήριο',
    'lab.gym-time_sub': 'Κάρτα κάτω από τον όγκο: ανά προπόνηση και την εβδομάδα, ώρες ανά εύρος· πάνω από 4 ώ δεν μετράνε',
    'lab.header-island-safe': 'Κεφαλίδα: νησί στο κέντρο',
    'lab.header-island-safe_sub': 'Το λογότυπο δεν μπαίνει κάτω από το νησί· σε στενές οθόνες το όνομα σε δύο γραμμές',
    'lab.exercise-eq-name': 'Προπόνηση: εξοπλισμός στο όνομα',
    'lab.exercise-eq-name_sub': 'Hammer Curl (αλτήρες) — οι παρόμοιες ασκήσεις δεν μπερδεύονται',
    'lab.muscle-badge-ds': 'Προπόνηση: σήμα μυός',
    'lab.muscle-badge-ds_sub': 'Στήθος, Τετρακέφαλος — στο χρώμα Push/Pull/Legs αντί για γκρι κεφαλαία',
    'lab.room-journal': 'Athlete Room: γραμμή ημερολογίου',
    'lab.room-journal_sub': 'Στην καρτέλα Προφίλ: πλήθος, τελευταία ημερομηνία, πάτημα ανοίγει το ημερολόγιο',
    'lab.ppl-capsule': 'Ισορροπία PPL: κάψουλες',
    'lab.ppl-capsule_sub': 'Στρογγυλεμένα τμήματα με εικονίδια· ο πρώτος λάμπει, οι άλλοι σβήνουν· διαφορά κάτω από 5 μονάδες — ισορροπία',
    'lab.cmd-pill': 'Πεδίο βοηθού: κάψουλα',
    'lab.cmd-pill_sub': 'Βοηθός και αναζήτηση ασκήσεων: μαύρη κάψουλα με απαλή λάμψη και εικονίδιο αριστερά· χωρίς τετράγωνο πλαίσιο στην εστίαση',
    'lab.core-local-chip': 'Βοηθός: συμπαγές τσιπ τοπικής λειτουργίας',
    'lab.core-local-chip_sub': 'Η ένδειξη τοπικής λειτουργίας γίνεται μικρό τσιπ· πάτα για ανάπτυξη',
  },
};

/**
 * Перевод ключа Лаборатории: сначала ищет в `LAB_DICT` для текущего языка
 * (с откатом к `en`), если ключа там нет — делегирует в основной `t()`.
 * @param {string} key
 * @param {Record<string, string|number>} [params]
 * @returns {string}
 */
export function labT(key, params) {
  const lang = getLang();
  const dict = LAB_DICT[/** @type {'en'|'ru'|'el'} */ (lang)] || LAB_DICT.en;
  const hit = dict[key] ?? LAB_DICT.en[key];
  if (hit !== undefined) {
    if (!params) return hit;
    return hit.replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? ''));
  }
  return t(key, params);
}
