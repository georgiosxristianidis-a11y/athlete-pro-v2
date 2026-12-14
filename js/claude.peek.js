// @ts-check
/**
 * claude.peek.js — FAB Hold-to-Peek (380ms) Quick-Brief card.
 *
 * Contracts:
 *  - Lazy-imported from claude.view.js on 380ms long-press (zero boot-graph cost).
 *  - Zero innerHTML (DOM API only), zero emojis (SVG only), zero DB.* calls
 *    (reads readiness strictly via intel.store.js fetchReadiness()).
 *  - Integrates with Nav.registerOverlay / unregisterOverlay for Back & Escape.
 */
import { fetchReadiness } from './intel.store.js';
import { haptic } from './shared/utils.js';
import { getLang, isRu } from './locale.store.js';
import { Nav } from './shell.js';

const PEEK_OVERLAY_ID = 'claude-fab-peek';
const SVG_NS = 'http://www.w3.org/2000/svg';

function _peekCopy() {
  if (getLang() === 'el') {
    return {
      eyebrow: 'ΓΡΗΓΟΡΗ ΕΙΚΟΝΑ · P.A.N.D.A.',
      readiness: 'ΕΤΟΙΜΟΤΗΤΑ',
      acwr: 'ACWR',
      cns: 'ΚΝΣ',
      close: 'Κλείσιμο',
      acwrBtn: 'Τι είναι το ACWR;',
      openBtn: 'Άνοιγμα Core →',
      optNote: 'Το ACWR βρίσκεται στη ζώνη 0.8–1.3 — παράθυρο ασφαλούς προόδου.',
      lowNote: 'Το ACWR είναι κάτω από 0.8 — χαμηλό πρόσφατο φορτίο.',
      highNote: 'Το ACWR ξεπερνά το 1.3 — αυξημένο φορτίο, κράτα έλεγχο στην κόπωση.',
      noDataNote: 'Χρειάζονται ≥ 4 προπονήσεις σε 28 ημέρες για υπολογισμό ACWR και ετοιμότητας.',
    };
  }
  if (isRu()) {
    return {
      eyebrow: 'ЖИВОЙ СРЕЗ · P.A.N.D.A.',
      readiness: 'ГОТОВНОСТЬ',
      acwr: 'ACWR',
      cns: 'ЦНС',
      close: 'Закрыть',
      acwrBtn: 'Что такое ACWR?',
      openBtn: 'Открыть Core →',
      optNote: 'Нагрузка ACWR в оптиме (0.8–1.3) — окно для прогрессии открыто.',
      lowNote: 'Нагрузка ACWR ниже 0.8 — можно плавно повышать рабочий объём.',
      highNote: 'Нагрузка ACWR выше 1.3 — повышенный риск перегруза, береги восстановление.',
      noDataNote: 'Мало данных: нужно ≥ 4 тренировок за 28 дней для расчёта ACWR и готовности.',
    };
  }
  return {
    eyebrow: 'LIVE SNAPSHOT · P.A.N.D.A.',
    readiness: 'READINESS',
    acwr: 'ACWR',
    cns: 'CNS',
    close: 'Close',
    acwrBtn: 'What is ACWR?',
    openBtn: 'Open Core →',
    optNote: 'ACWR sits inside the 0.8–1.3 sweet spot — safe progression window open.',
    lowNote: 'ACWR is below 0.8 — room to build training volume gradually.',
    highNote: 'ACWR is above 1.3 — elevated load spike, watch recovery closely.',
    noDataNote: 'Not enough data yet: log ≥ 4 sessions over 28 days to compute ACWR and readiness.',
  };
}

/** @param {import('./intel.engine.js').Readiness | null} data */
function _formatSnapshot(data, L) {
  const noData = !data || data.confidence === 'none' || data.index == null;
  const acwrVal = Number.isFinite(data?.raw?.acwr) ? /** @type {number} */ (data.raw.acwr) : null;
  const cnsVal = Number.isFinite(data?.cns) ? Math.max(0, Math.min(100, Math.round(data.cns))) : null;
  const readyVal = noData ? '—' : `${Math.max(0, Math.min(100, Math.round(data.index)))}%`;
  const acwrStr = acwrVal === null ? '—' : acwrVal.toFixed(2);
  const cnsStr = cnsVal === null || noData ? '—' : `${cnsVal}%`;

  let note = L.noDataNote;
  if (!noData && acwrVal !== null) {
    if (acwrVal < 0.8) note = L.lowNote;
    else if (acwrVal > 1.3) note = L.highNote;
    else note = L.optNote;
  } else if (!noData) {
    note = L.noDataNote;
  }
  return { readyVal, acwrStr, cnsStr, note, noData };
}

function _closeIcon() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', 'M18 6L6 18M6 6l12 12');
  svg.appendChild(p);
  return svg;
}

function _makeStat(labelText, valText) {
  const box = document.createElement('div');
  box.className = 'fab-peek-stat';
  const k = document.createElement('span');
  k.className = 'fab-peek-k';
  k.textContent = labelText;
  const v = document.createElement('span');
  v.className = 'fab-peek-v';
  v.textContent = valText;
  box.append(k, v);
  return box;
}

export function closeFabPeek() {
  const existing = document.getElementById(PEEK_OVERLAY_ID);
  if (!existing) return;
  existing.remove();
  Nav.unregisterOverlay?.(PEEK_OVERLAY_ID);
  const fabContainer = /** @type {any} */ (document.getElementById('claude-fab-container'));
  fabContainer?._mascotCtrl?.clearHoverLook?.();
}

/**
 * Open the FAB Quick-Peek dialog card with real readiness/ACWR/CNS snapshot.
 * @param {HTMLElement | null} [fabContainer]
 */
export async function openFabPeek(fabContainer = null) {
  closeFabPeek();
  const L = _peekCopy();
  let data = null;
  try {
    data = await fetchReadiness();
  } catch {
    data = null;
  }
  const snap = _formatSnapshot(data, L);

  const root = document.createElement('div');
  root.id = PEEK_OVERLAY_ID;
  root.className = 'fab-peek-overlay';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', L.eyebrow);

  const card = document.createElement('div');
  card.className = 'fab-peek-card';

  const head = document.createElement('div');
  head.className = 'fab-peek-head';
  const dot = document.createElement('span');
  dot.className = 'fab-peek-dot';
  dot.setAttribute('aria-hidden', 'true');
  const eyebrow = document.createElement('span');
  eyebrow.className = 'fab-peek-eyebrow';
  eyebrow.textContent = L.eyebrow;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'fab-peek-close';
  closeBtn.setAttribute('aria-label', L.close);
  closeBtn.appendChild(_closeIcon());
  closeBtn.addEventListener('click', () => {
    haptic(6);
    closeFabPeek();
  });
  head.append(dot, eyebrow, closeBtn);

  const metrics = document.createElement('div');
  metrics.className = 'fab-peek-metrics';
  metrics.append(
    _makeStat(L.readiness, snap.readyVal),
    _makeStat(L.acwr, snap.acwrStr),
    _makeStat(L.cns, snap.cnsStr)
  );

  const note = document.createElement('p');
  note.className = 'fab-peek-note';
  note.textContent = snap.note;

  const actions = document.createElement('div');
  actions.className = 'fab-peek-actions';

  const acwrBtn = document.createElement('button');
  acwrBtn.type = 'button';
  acwrBtn.className = 'fab-peek-btn';
  acwrBtn.textContent = L.acwrBtn;
  acwrBtn.addEventListener('click', async () => {
    haptic(10);
    closeFabPeek();
    const { IntelView } = await import('./intel.view.js');
    IntelView.openWith?.({ kpi: 'acwr', explain: true });
    window.Nav?.go('s-intel');
  });

  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.className = 'fab-peek-cta';
  openBtn.textContent = L.openBtn;
  openBtn.addEventListener('click', () => {
    haptic(10);
    closeFabPeek();
    window.Nav?.go('s-intel');
  });

  actions.append(acwrBtn, openBtn);
  card.append(head, metrics, note, actions);
  root.appendChild(card);

  let backdropDown = false;
  root.addEventListener('pointerdown', (e) => {
    backdropDown = e.target === root;
  });
  root.addEventListener('click', (e) => {
    if (backdropDown && e.target === root) closeFabPeek();
    backdropDown = false;
  });

  const mountTarget = document.getElementById('app') || document.body;
  mountTarget.appendChild(root);
  Nav.registerOverlay?.({ id: PEEK_OVERLAY_ID, el: root, close: closeFabPeek });

  const ctrl = /** @type {any} */ (fabContainer)?._mascotCtrl;
  ctrl?.setHoverLook?.(0, 0.25);
  ctrl?.triggerSniff?.(false, 0.26);
}
