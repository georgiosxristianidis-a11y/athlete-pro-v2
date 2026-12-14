// @ts-check
/**
 * intel.air.js — P.A.N.D.A. Core AIR ×2 (B1 + T4 · 60/30/10) Hero, KPI Explainers,
 * 140px/44px Single-WebGL 2.5D Rig lifecycle, Chronological Chat & Gemini Voice Aura.
 *
 * Contracts:
 *  - 0 raw innerHTML (strictly DOM APIs + createElement / createElementNS / textContent).
 *  - 0 DB.* calls (pure UI/controller fed by intel.view.js / intel.store.js).
 *  - 0 static imports of panda-rig.js (lazy import keeps boot-graph clean).
 *  - <= 1 active WebGL context (pauses FAB rig before mounting Core rig, destroys Core
 *    rig synchronously when leaving s-intel).
 *  - 0 emojis (SVG only), 3-lang ru/en/el copy, high-contrast tokens (>=10:1 / >=6:1).
 */
import { getLang, isRu } from './locale.store.js';
import { haptic, listenerGroup } from './shared/utils.js';
import { MIN_DATA, WEIGHTS, CNS } from './intel.engine.js';
import { formatAirMarkdown } from './shared/air-markdown.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export const SEG_KEYS = /** @type {const} */ (['summary', 'biometrics', 'analyze', 'generate']);

/** @type {any} */
let _coreRigCtrl = null;
/** @type {ReturnType<typeof listenerGroup> | null} */
let _coreUiGroup = null;
/** @type {ReturnType<typeof listenerGroup> | null} */
let _navTearGroup = null;
let _mountGen = 0;
let _selectedKpi = /** @type {'readiness'|'acwr'} */ ('readiness');
let _explainerOpen = false;
let _selectedSeg = 0;
let _lastBreathKick = 0;
let _peekHideTimer = 0;
let _pendingOpenOpts = /** @type {{ kpi?: 'readiness'|'acwr', explain?: boolean } | null} */ (null);

export function airCopy() {
  if (getLang() === 'el') {
    return {
      kpiReady: 'ΕΤΟΙΜΟΤΗΤΑ',
      kpiAcwr: 'ACWR',
      acwrOpt: 'ΑΡΙΣΤΟ',
      acwrLow: 'ΧΑΜΗΛΟ',
      acwrHigh: 'ΡΙΣΚΟ',
      noDataReady: 'λίγα δεδομένα',
      noDataAcwr: '<4 προπ.',
      formulaShow: 'Τύπος ▾',
      formulaHide: 'Κλείσιμο ▴',
      holdBadge: 'ΚΡΑΤΗΜΑ',
      launch: 'Άνοιγμα →',
      stop: 'Διακοπή',
      stopped: 'Η απάντηση διακόπηκε.',
      thinking: 'Υπολογισμός από το ιστορικό…',
      retry: 'Ξανά',
      errTitle: 'Χωρίς απόκριση AI',
      srcLocal: 'Τοπικά',
      srcClaude: 'Claude',
      srcGemini: 'Gemini',
      speak: 'Ανάγνωση',
      stopSpeak: 'Στοπ',
      orbLabel: 'P.A.N.D.A. 2.5D Rig 140px',
      segGroupLabel: 'Λειτουργίες P.A.N.D.A. Core',
      readyInsightOk: 'Η αποκατάσταση είναι σε καλή ζώνη — έτοιμος για ποιοτικό έργο.',
      readyInsightLow: 'Η ετοιμότητα είναι χαμηλή — μείωσε όγκο ή δώσε έμφαση στην αποκατάσταση.',
      readyInsightNone: 'Χρειάζονται ≥ 4 προπονήσεις σε 28 ημέρες για πλήρη υπολογισμό ετοιμότητας.',
      acwrInsightOpt: 'Ο δείκτης ACWR είναι στη ζώνη 0.8–1.3 — χαμηλός κίνδυνος υπερφόρτωσης.',
      acwrInsightLow: 'Ο δείκτης ACWR είναι κάτω από 0.8 — χαμηλό πρόσφατο φορτίο.',
      acwrInsightHigh: 'Ο δείκτης ACWR ξεπερνά το 1.3 — αυξημένο φορτίο, κράτα έλεγχο στην κόπωση.',
      acwrInsightNone: 'Το ACWR υπολογίζεται τοπικά μόλις υπάρχουν ≥ 4 προπονήσεις σε 28 ημέρες.',
      acwrPlain: 'Το ACWR συγκρίνει το φορτίο των τελευταίων 7 ημερών με τη συνήθη βάση 28 ημερών.',
      acwrFormula: 'Οξύ (7ημ) ÷ (Χρόνιο (28ημ) / 4)',
      zLow: '<0.8 χαμηλό',
      zOpt: '0.8–1.3 άριστο',
      zHigh: '>1.3 ρίσκο',
      acwrFoot: `Υπολογίζεται τοπικά όταν υπάρχουν ≥ ${MIN_DATA.chronicSessions} προπονήσεις σε 28 ημέρες.`,
      readyPlain: 'Ο δείκτης ετοιμότητας συνδυάζει 4 σταθμισμένους παράγοντες του κύκλου σου:',
      readyWeights: [
        { key: 'acwr', label: 'Φορτίο ACWR', pct: `${Math.round(WEIGHTS.acwr * 100)}%` },
        { key: 'recovery', label: 'Αποκατάσταση', pct: `${Math.round(WEIGHTS.recovery * 100)}%` },
        { key: 'trend', label: 'Τάση όγκου', pct: `${Math.round(WEIGHTS.trend * 100)}%` },
        { key: 'monotony', label: 'Μονοτονία', pct: `${Math.round(WEIGHTS.monotony * 100)}%` },
      ],
      cnsFoot: (cns) =>
        `ΚΝΣ ${cns}: βαριά σετ ≥${Math.round(CNS.intensity * 100)}% 1RM θέλουν ${CNS.hours}ω, απλή προπόνηση ${CNS.baseHours}ω.`,
      noDataLabel: 'χωρίς δεδομένα',
      weeklySpeech: (score, summary) => `Η εβδομαδιαία πρόοδός σου: ${score} βαθμοί. ${summary}`,
      planPrompt: 'Φτιάξε μου μια στοχευμένη προπόνηση για σήμερα με βάση το τρέχον ACWR και την αποκατάσταση.',
      segs: {
        summary: {
          tab: 'Σύνοψη',
          eyebrow: 'ΕΒΔΟΜΑΔΑ',
          title: 'Σύνοψη όγκου και προόδου',
          desc: 'Συνοπτική εικόνα όγκου, RPE και παραθύρου προόδου.',
          peek: 'Αξιολογεί τον όγκο εβδομάδας, το μέσο RPE και τα νέα ρεκόρ 1RM από το ιστορικό σου.',
        },
        biometrics: {
          tab: 'Βιομετρία',
          eyebrow: 'ΡΑΝΤΑΡ 72Ω',
          title: 'ΚΝΣ και αποκατάσταση μυών',
          desc: '2.5D χάρτης μυϊκής κόπωσης 72ω και φορτίου ΚΝΣ.',
          peek: 'Δείχνει κόπωση ΚΝΣ (72ω για βαριά σετ ≥85% 1RM) και κατάσταση κάθε μυϊκής ομάδας.',
        },
        analyze: {
          tab: 'Ανάλυση',
          eyebrow: 'ΑΝΑΛΥΣΗ ΣΕΤ',
          title: 'Έλεγχος φορτίων και RPE',
          desc: 'Εντοπίζει πλατό, κόπωση και πού χωράει αύξηση βάρους.',
          peek: 'Ελέγχει τα τελευταία εργαζόμενα σετ με βάση RPE/όγκου και προτείνει επόμενο βήμα.',
        },
        generate: {
          tab: 'Πλάνο',
          eyebrow: 'ΝΕΑ ΣΥΝΕΔΡΙΑ',
          title: 'Σχεδιασμός σημερινής προπόνησης',
          desc: 'Έτοιμο σετ-λιστ προσαρμοσμένο στο ACWR και την αποκατάσταση.',
          peek: 'Δημιουργεί πρόγραμμα για σήμερα με ασκήσεις, σετ και εντάσεις βάσει των φρέσκων μυών.',
        },
      },
    };
  }
  if (isRu()) {
    return {
      kpiReady: 'ГОТОВНОСТЬ',
      kpiAcwr: 'ACWR',
      acwrOpt: 'ОПТИМ',
      acwrLow: 'НЕДОГРУЗ',
      acwrHigh: 'РИСК',
      noDataReady: 'мало данных',
      noDataAcwr: 'история <4',
      formulaShow: 'Формула ▾',
      formulaHide: 'Свернуть ▴',
      holdBadge: 'УДЕРЖАНИЕ',
      launch: 'Открыть →',
      stop: 'Остановить',
      stopped: 'Генерация остановлена.',
      thinking: 'Считаю по твоему журналу…',
      retry: 'Повторить',
      errTitle: 'Нет ответа от ИИ',
      srcLocal: 'Локально',
      srcClaude: 'Claude',
      srcGemini: 'Gemini',
      speak: 'Озвучить',
      stopSpeak: 'Стоп',
      orbLabel: 'P.A.N.D.A. 2.5D Rig 140px',
      segGroupLabel: 'Режимы P.A.N.D.A. Core',
      readyInsightOk: 'Восстановление в норме — можно уверенно работать по плану.',
      readyInsightLow: 'Готовность снижена — лучше сбавить объём и дать телу восстановиться.',
      readyInsightNone: 'Мало данных — индекс готовности откроется после накопления истории тренировок.',
      acwrInsightOpt: 'ACWR в оптиме (0.8–1.3) — риск перетрена низкий.',
      acwrInsightLow: 'ACWR ниже 0.8 — нагрузка снижена, можно плавно добавлять объём.',
      acwrInsightHigh: 'ACWR выше 1.3 — скачок нагрузки, следи за восстановлением.',
      acwrInsightNone: 'ACWR считается локально при ≥ 4 тренировках за последние 28 дней.',
      acwrPlain: 'ACWR сравнивает твою нагрузку за последние 7 дней с привычной базой за 28 дней.',
      acwrFormula: 'Острая (7 дн) ÷ (Хроническая (28 дн) / 4)',
      zLow: '<0.8 недогруз',
      zOpt: '0.8–1.3 оптим',
      zHigh: '>1.3 риск',
      acwrFoot: `Считается локально из журнала при ≥ ${MIN_DATA.chronicSessions} сессиях за 28 дней.`,
      readyPlain: 'Индекс готовности складывается из 4 независимых весов твоего цикла:',
      readyWeights: [
        { key: 'acwr', label: 'Нагрузка ACWR', pct: `${Math.round(WEIGHTS.acwr * 100)}%` },
        { key: 'recovery', label: 'Восстановление', pct: `${Math.round(WEIGHTS.recovery * 100)}%` },
        { key: 'trend', label: 'Тренд объёма', pct: `${Math.round(WEIGHTS.trend * 100)}%` },
        { key: 'monotony', label: 'Монотонность', pct: `${Math.round(WEIGHTS.monotony * 100)}%` },
      ],
      cnsFoot: (cns) =>
        `ЦНС ${cns}: тяжёлые подходы ≥${Math.round(CNS.intensity * 100)}% от 1ПМ требуют ${CNS.hours}ч, обычная сессия — ${CNS.baseHours}ч.`,
      noDataLabel: 'нет данных',
      weeklySpeech: (score, summary) => `Твой прогресс за неделю: ${score} баллов. ${summary}`,
      planPrompt: 'Собери тренировку на сегодня с учётом текущего ACWR, усталости ЦНС и свежих мышц.',
      segs: {
        summary: {
          tab: 'Сводка',
          eyebrow: 'НЕДЕЛЬНЫЙ ИТОГ',
          title: 'Разбор недели и прогресса',
          desc: 'Краткий итог тоннажа, RPE и окна прогрессии.',
          peek: 'Считает тоннаж недели, средний RPE и новые рекорды 1ПМ по твоему журналу.',
        },
        biometrics: {
          tab: 'Биометрия',
          eyebrow: 'РАДАР 72 ЧАСА',
          title: 'ЦНС и карта мышц 72ч',
          desc: 'Полная 2.5D-карта восстановления мышц и нервной системы.',
          peek: 'Показывает остаток усталости ЦНС (окно 72ч для ≥85% 1ПМ) и статус каждой мышечной группы.',
        },
        analyze: {
          tab: 'Анализ',
          eyebrow: 'РАЗБОР СЕССИЙ',
          title: 'Анализ весов, плато и RPE',
          desc: 'Проверка динамики подходов, отказов и готовности к шагу веса.',
          peek: 'Разбирает последние рабочие подходы по объёму/RPE и показывает точки роста.',
        },
        generate: {
          tab: 'План',
          eyebrow: 'ГЕНЕРАТОР СЕССИИ',
          title: 'Собрать тренировку под ACWR',
          desc: 'Готовый сет-лист с весами и отдыхом под текущую форму.',
          peek: 'Собирает тренировку на сегодня с учётом текущего ACWR, свежих мышц и истории.',
        },
      },
    };
  }
  return {
    kpiReady: 'READINESS',
    kpiAcwr: 'ACWR',
    acwrOpt: 'OPTIMAL',
    acwrLow: 'UNDERLOAD',
    acwrHigh: 'SPIKE',
    noDataReady: 'low data',
    noDataAcwr: '<4 logs',
    formulaShow: 'Formula ▾',
    formulaHide: 'Hide ▴',
    holdBadge: 'HOLD PEEK',
    launch: 'Open →',
    stop: 'Stop',
    stopped: 'Generation stopped.',
    thinking: 'Computing from your log…',
    retry: 'Retry',
    errTitle: 'Coach unreachable',
    srcLocal: 'On-device',
    srcClaude: 'Claude',
    srcGemini: 'Gemini',
    speak: 'Speak',
    stopSpeak: 'Stop',
    orbLabel: 'P.A.N.D.A. 2.5D Rig 140px',
    segGroupLabel: 'P.A.N.D.A. Core modes',
    readyInsightOk: 'Recovery is solid — cleared for quality progression today.',
    readyInsightLow: 'Readiness is depressed — consider trimming volume and prioritizing recovery.',
    readyInsightNone: 'Not enough data yet — log more sessions to unlock your readiness index.',
    acwrInsightOpt: 'ACWR sits inside the 0.8–1.3 sweet spot — low overtraining risk.',
    acwrInsightLow: 'ACWR is below 0.8 — recent load is light, safe to build volume.',
    acwrInsightHigh: 'ACWR exceeds 1.3 — elevated load spike, watch fatigue closely.',
    acwrInsightNone: 'ACWR is computed on-device once ≥ 4 sessions exist in the last 28 days.',
    acwrPlain: 'ACWR compares your last 7 days of training load against your 28-day weekly baseline.',
    acwrFormula: 'Acute (7d) ÷ (Chronic (28d) / 4)',
    zLow: '<0.8 underload',
    zOpt: '0.8–1.3 sweet spot',
    zHigh: '>1.3 spike',
    acwrFoot: `Computed on-device when ≥ ${MIN_DATA.chronicSessions} sessions exist in the last 28 days.`,
    readyPlain: 'Your readiness index blends 4 weighted factors from your training log:',
    readyWeights: [
      { key: 'acwr', label: 'ACWR load', pct: `${Math.round(WEIGHTS.acwr * 100)}%` },
      { key: 'recovery', label: 'Recovery', pct: `${Math.round(WEIGHTS.recovery * 100)}%` },
      { key: 'trend', label: 'Volume trend', pct: `${Math.round(WEIGHTS.trend * 100)}%` },
      { key: 'monotony', label: 'Monotony', pct: `${Math.round(WEIGHTS.monotony * 100)}%` },
    ],
    cnsFoot: (cns) =>
      `CNS ${cns}: heavy sets ≥${Math.round(CNS.intensity * 100)}% e1RM take ${CNS.hours}h recovery; standard sessions take ${CNS.baseHours}h.`,
    noDataLabel: 'no data',
    weeklySpeech: (score, summary) => `Your weekly progress: ${score} points. ${summary}`,
    planPrompt: 'Build a focused workout for today calibrated to my current ACWR, CNS fatigue, and fresh muscles.',
    segs: {
      summary: {
        tab: 'Summary',
        eyebrow: 'WEEKLY SNAPSHOT',
        title: 'Weekly volume & progress',
        desc: 'Concise tonnage, RPE and progression window review.',
        peek: 'Computes weekly tonnage, average RPE and new e1RM PRs locally from your log.',
      },
      biometrics: {
        tab: 'Biometrics',
        eyebrow: '72H RADAR',
        title: 'CNS & 72h muscle map',
        desc: 'Full 2.5D muscle recovery map and nervous system load.',
        peek: 'Shows remaining CNS fatigue (72h window for ≥85% e1RM sets) and per-muscle readiness.',
      },
      analyze: {
        tab: 'Analyze',
        eyebrow: 'LIFT REVIEW',
        title: 'Loads, plateaus & RPE',
        desc: 'Inspects working sets, fatigue drift and progression readiness.',
        peek: 'Reviews recent working sets by volume/RPE and highlights next load targets.',
      },
      generate: {
        tab: 'Plan',
        eyebrow: 'SESSION BUILDER',
        title: 'Build workout for your ACWR',
        desc: 'Ready set-list calibrated to your current recovery state.',
        peek: 'Builds today’s workout tailored to your ACWR, fresh muscle groups and history.',
      },
    },
  };
}

/** Queue initial hero KPI focus (e.g. from FAB Quick-Peek "What is ACWR?"). */
export function setPendingOpenOpts(opts) {
  _pendingOpenOpts = opts || null;
}

/** Consume queued open opts once on load(). */
export function consumePendingOpenOpts() {
  const o = _pendingOpenOpts;
  _pendingOpenOpts = null;
  if (o?.kpi === 'acwr' || o?.kpi === 'readiness') _selectedKpi = o.kpi;
  if (typeof o?.explain === 'boolean') _explainerOpen = o.explain;
  return o;
}

export function formatWeeklySpeech(score, summary) {
  return airCopy().weeklySpeech(score, summary || '');
}

/**
 * Pure pin percentage for ACWR ratio inside the 3-zone track
 * ([0..0.8 -> 0..30.8%], [0.8..1.3 -> 30.8..69.2%], [1.3..2.0 -> 69.2..100%]).
 * @param {number|null|undefined} ratio
 * @returns {number|null}
 */
export function acwrPinPercent(ratio) {
  if (!Number.isFinite(ratio)) return null;
  const r = Math.max(0, Math.min(2.0, /** @type {number} */ (ratio)));
  let pct;
  if (r <= 0.8) pct = (r / 0.8) * 30.8;
  else if (r <= 1.3) pct = 30.8 + ((r - 0.8) / 0.5) * 38.4;
  else pct = 69.2 + ((r - 1.3) / 0.7) * 30.8;
  return Math.round(Math.max(3, Math.min(97, pct)) * 10) / 10;
}

/** Pure zone classification for ACWR. */
export function acwrZone(ratio) {
  if (!Number.isFinite(ratio)) return 'none';
  if (/** @type {number} */ (ratio) < 0.8) return 'low';
  if (/** @type {number} */ (ratio) > 1.3) return 'high';
  return 'opt';
}

export function nowTimeStr() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function sourceLabel(isLocal, engine) {
  const L = airCopy();
  if (isLocal) return L.srcLocal;
  return engine === 'gemini' ? L.srcGemini : L.srcClaude;
}

/** Create compact 44px orb HTML for the Core header (uses single mirrored rig canvas). */
export function compactOrbHtml() {
  return `<div class="intel-compact-orb" id="intel-compact-orb" aria-hidden="true">
    <span class="intel-orb-gemini-aura" aria-hidden="true"></span>
    <span class="intel-orb-thinking-spin" aria-hidden="true"></span>
    <span class="intel-orb-ring intel-orb-ring--sm" aria-hidden="true"></span>
    <span class="intel-orb-media">
      <img class="intel-orb-fallback" src="assets/panda-rig/face-1x1-rest.webp" alt="" aria-hidden="true">
      <canvas class="intel-compact-canvas" id="intel-compact-canvas" data-rig-fallback-w="44" data-rig-fallback-h="44" aria-hidden="true"></canvas>
    </span>
  </div>`;
}

/** Ensure #intel-journal-tpl exists even when core-composer-dock is OFF so header Journal button always works. */
export function ensureJournalTemplate(screen, L) {
  if (!screen || document.getElementById('intel-journal-tpl')) return;
  const tpl = document.createElement('template');
  tpl.id = 'intel-journal-tpl';
  const sheet = document.createElement('div');
  sheet.className = 'modal-sheet intel-journal-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', L.logs);

  const handle = document.createElement('div');
  handle.className = 'modal-handle';

  const header = document.createElement('div');
  header.className = 'modal-header';
  const title = document.createElement('div');
  title.className = 'modal-title';
  title.textContent = L.logs;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn-icon-sm';
  closeBtn.setAttribute('data-action', 'intel:closeJournal');
  closeBtn.setAttribute('aria-label', L.close);
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M18 6L6 18M6 6l12 12');
  svg.appendChild(p);
  closeBtn.appendChild(svg);
  header.append(title, closeBtn);

  const statusPill = document.createElement('span');
  statusPill.className = 'intel-logs-status';
  statusPill.id = 'intel-logs-status-pill';
  const logsBox = document.createElement('div');
  logsBox.id = 'intel-logs-container';

  sheet.append(handle, header, statusPill, logsBox);
  tpl.content.appendChild(sheet);
  screen.appendChild(tpl);
}

/** Tear down Core 2.5D rig and UI listeners cleanly (frees WebGL context -> 0, invalidates pending mounts). */
export function teardownCoreRig() {
  _mountGen += 1;
  clearPeekHide();
  _coreUiGroup?.release();
  _coreUiGroup = null;
  if (_coreRigCtrl) {
    try {
      _coreRigCtrl.destroy();
    } catch {
      /* ignore teardown errors */
    }
    _coreRigCtrl = null;
  }
  const screen = document.getElementById('s-intel');
  screen?.style.setProperty('--voice-lvl', '0');
  document.getElementById('intel-compact-orb')?.classList.remove('is-speaking', 'is-thinking');
  document.getElementById('intel-hero-orb-slot')?.classList.remove('is-speaking', 'is-thinking');
}

/** Pause Core 2.5D rig (e.g. while biometrics WebGL2 muscle-lumen overlay is open). */
export function pauseCoreRig() {
  _coreRigCtrl?.pause?.();
}

/** Resume Core 2.5D rig after a full-screen WebGL2 overlay closes on s-intel. */
export function resumeCoreRig() {
  const intel = document.getElementById('s-intel');
  if (intel && !intel.classList.contains('active')) return;
  _coreRigCtrl?.resume?.();
}

export function beginCoreMount() {
  _ensureNavTeardownListener();
  teardownCoreRig();
  consumePendingOpenOpts();
  return _mountGen;
}

export function isCoreMountCurrent(gen) {
  return gen === _mountGen;
}

export function attachCoreRigController(gen, ctrl, uiGroup) {
  if (gen !== _mountGen) {
    uiGroup?.release?.();
    try {
      ctrl?.destroy?.();
    } catch {
      /* ignore stale mount cleanup */
    }
    return false;
  }
  _coreRigCtrl = ctrl;
  _coreUiGroup = uiGroup;
  return true;
}

export function getCoreRigCtrl() {
  return _coreRigCtrl;
}

export function getHeroUiState() {
  return { selectedKpi: _selectedKpi, explainerOpen: _explainerOpen, selectedSeg: _selectedSeg };
}

export function setHeroUiState(next) {
  if (next?.selectedKpi === 'readiness' || next?.selectedKpi === 'acwr') _selectedKpi = next.selectedKpi;
  if (typeof next?.explainerOpen === 'boolean') _explainerOpen = next.explainerOpen;
  if (Number.isInteger(next?.selectedSeg)) _selectedSeg = next.selectedSeg;
}

export function clearPeekHide() {
  clearTimeout(_peekHideTimer);
  _peekHideTimer = 0;
}

export function schedulePeekHide(fn, ms) {
  clearPeekHide();
  _peekHideTimer = window.setTimeout(fn, ms);
}

function _ensureNavTeardownListener() {
  if (_navTearGroup) return;
  _navTearGroup = listenerGroup();
  _navTearGroup.add('ap-nav-change', (e) => {
    const id = /** @type {CustomEvent} */ (e)?.detail?.id;
    if (id && id !== 's-intel') {
      teardownCoreRig();
    }
  });
}

/** Toggle compact chat mode (collapses 140px hero & B1 switcher, shows 44px compact header orb). */
export function setChatMode(active) {
  const screen = document.getElementById('s-intel');
  if (!screen) return;
  screen.classList.toggle('is-chat-mode', Boolean(active));
}

/** Toggle thinking spinner ring on active Core orb. */
export function setCoreThinking(on) {
  const compact = document.getElementById('intel-compact-orb');
  const heroSlot = document.getElementById('intel-hero-orb-slot');
  compact?.classList.toggle('is-thinking', Boolean(on));
  heroSlot?.classList.toggle('is-thinking', Boolean(on));
  if (on) {
    _coreRigCtrl?.setHoverLook?.(0, 0.14);
  } else {
    _coreRigCtrl?.clearHoverLook?.();
  }
}

/**
 * Drive Gemini-style speaking avatar aura from real AnalyserNode level (0..1).
 * @param {number} level 0..1 (0 stops speaking aura)
 */
export function setCoreVoiceLevel(level) {
  const screen = document.getElementById('s-intel');
  const compact = document.getElementById('intel-compact-orb');
  const heroSlot = document.getElementById('intel-hero-orb-slot');
  const clamped = Math.max(0, Math.min(1, Number(level) || 0));
  const speaking = clamped > 0.001;
  screen?.style.setProperty('--voice-lvl', clamped.toFixed(3));
  compact?.classList.toggle('is-speaking', speaking);
  heroSlot?.classList.toggle('is-speaking', speaking);

  if (speaking && _coreRigCtrl) {
    const now = performance.now();
    if (now - _lastBreathKick > 680) {
      _lastBreathKick = now;
      _coreRigCtrl.triggerBreathPulse?.(0.18 + clamped * 0.22);
    }
  }
}

/** Smart scroll to bottom of `.intel-body` (respects manual scroll upward unless force=true). */
export function scrollFeedSmart(force = false) {
  const body = document.querySelector('#s-intel .intel-body');
  if (!body) return;
  const distFromBottom = body.scrollHeight - body.scrollTop - body.clientHeight;
  if (force || distFromBottom < 96) {
    body.scrollTop = body.scrollHeight;
  }
}

/** Append user question bubble on the right in chronological order. */
export function appendUserBubble(feed, text) {
  if (!feed || !text) return null;
  const el = document.createElement('div');
  el.className = 'intel-msg-user';
  el.textContent = text;
  feed.appendChild(el);
  return el;
}

/** Build honest message footer: source + HH:MM + voice slot + Speak button (0 innerHTML). */
export function buildMsgFooter(srcText, speakLabel) {
  const footer = document.createElement('div');
  footer.className = 'intel-msg-footer';

  const meta = document.createElement('span');
  meta.className = 'intel-msg-source';
  meta.textContent = `${srcText} · ${nowTimeStr()}`;
  footer.appendChild(meta);

  const slot = document.createElement('span');
  slot.className = 'intel-voice-slot';
  footer.appendChild(slot);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'intel-msg-speak intel-feedback-speak';
  btn.setAttribute('data-action', 'intel:playAudio');
  btn.setAttribute('aria-label', speakLabel);
  btn.setAttribute('title', speakLabel);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('aria-hidden', 'true');
  const poly = document.createElementNS(SVG_NS, 'polygon');
  poly.setAttribute('points', '11 5 6 9 2 9 2 15 6 15 11 19 11 5');
  const p1 = document.createElementNS(SVG_NS, 'path');
  p1.setAttribute('d', 'M15.54 8.46a5 5 0 0 1 0 7.07');
  svg.append(poly, p1);

  const lbl = document.createElement('span');
  lbl.textContent = speakLabel;
  btn.append(svg, lbl);
  footer.appendChild(btn);

  return footer;
}

/** Build Error + Retry card inside a coach bubble (0 innerHTML). */
export function renderErrorCard(feedbackEl, feedbackText, message, onRetry) {
  const L = airCopy();
  feedbackEl.classList.add('is-error');
  feedbackEl.querySelector('.intel-feedback-speak')?.remove();
  feedbackText.replaceChildren();

  const card = document.createElement('div');
  card.className = 'intel-err-card';
  const title = document.createElement('div');
  title.className = 'intel-err-title';
  title.textContent = L.errTitle;
  const body = document.createElement('p');
  body.className = 'intel-err-text';
  body.textContent = message;
  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.className = 'intel-retry-btn';
  retryBtn.textContent = L.retry;
  retryBtn.addEventListener('click', () => {
    haptic(8);
    onRetry?.();
  });

  card.append(title, body, retryBtn);
  feedbackText.appendChild(card);
}

/** Render stopped notice cleanly when user cancels stream via Stop button. */
export function renderStoppedNotice(feedbackEl, feedbackText) {
  const L = airCopy();
  feedbackEl.querySelector('.intel-typing')?.remove();
  const hasSkeleton = Boolean(feedbackText.querySelector('.intel-skeleton'));
  if (hasSkeleton) {
    feedbackText.replaceChildren();
  }
  const note = document.createElement('div');
  note.className = 'intel-msg-stopped';
  note.textContent = L.stopped;
  feedbackText.appendChild(note);
}

/**
 * Restore chronological chat history from intel.store.js _memory on re-entering Core.
 * Uses DOMParser / template cloning via formatAirMarkdown (0 raw innerHTML assignments here).
 */
export function restoreChatHistory(feed, memory, buildWorkoutCard, srcText) {
  if (!feed || !Array.isArray(memory) || !memory.length) return false;
  const L = airCopy();
  for (const msg of memory) {
    if (msg.role === 'user') {
      appendUserBubble(feed, msg.content);
    } else if (msg.role === 'assistant') {
      const card = document.createElement('div');
      card.className = 'intel-feedback intel-msg-coach';
      const bodyWrap = document.createElement('div');
      bodyWrap.className = 'intel-feedback-text';
      const rendered = formatAirMarkdown(msg.content, buildWorkoutCard, { final: true });
      bodyWrap.insertAdjacentHTML('beforeend', rendered);
      card.append(bodyWrap, buildMsgFooter(srcText, L.speak));
      feed.appendChild(card);
    }
  }
  setChatMode(true);
  scrollFeedSmart(true);
  return true;
}
