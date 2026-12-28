// @ts-check
/**
 * REST-FULL (флаг rest-fullscreen) + v2 (отдельный флаг rest-fullscreen-v2, OFF):
 * полноэкранный отсчёт отдыха, грузится лениво. При v2 OFF поведение и DOM
 * побитно прежние; при v2 ON — FLIP-морф из Острова, velocity fling, дыхание 4–2–6
 * (композиторские transform/opacity), +15 kick и выход по --t-exit (140 мс без обрыва).
 * Узлы создаются один раз на открытие (без innerHTML), тик меняет только текст и классы.
 */
import { State, isPending } from '../workout.store.js';
import { t, tri } from '../locale.store.js';
import { flag } from '../flags.js';
import { haptic } from './utils.js';
import { islandLabel } from './exercise-shorthand.js';
import { nextSetLine } from './rest-next-set.js';
import { ensureCss } from './lazy-css.js';
import { SWIPE_CLOSE_PX } from './sheet.js';
import {
  fmtRest,
  restPhase,
  litTicks,
  TICKS,
  breathPhase,
  islandMorphFromRects,
  shouldDismissSwipe,
  swipeDragTransform,
} from './rest-full-math.js';

const ID = 'rest-full';
const BREATH_KEY = 'ap-rf-breath';
const EXIT_CLEANUP_MS = 160; // > var(--t-exit) 140ms: выход не обрывается в полёте
/** @type {HTMLElement|null} */
let _host = null;
let _v2 = false;
/** @type {ReturnType<typeof setInterval>|undefined} */
let _over;
/** @type {ReturnType<typeof setInterval>|undefined} */
let _breath;
let _breathStart = 0;

const $ = (/** @type {string} */ s) => /** @type {HTMLElement} */ (_host?.querySelector(s));

function _reducedMotion() {
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function _readBreathPref() {
  try {
    return localStorage.getItem(BREATH_KEY) !== '0';
  } catch {
    return true;
  }
}

function _saveBreathPref(/** @type {boolean} */ on) {
  try {
    localStorage.setItem(BREATH_KEY, on ? '1' : '0');
  } catch {
    /* приватный режим */
  }
}

/** @param {Element} parent @param {string} tag @param {string} cls @param {string} [label] */
function _el(parent, tag, cls, label) {
  const el = document.createElement(tag);
  el.className = cls;
  if (tag === 'button') el.setAttribute('type', 'button');
  if (label) el.setAttribute('aria-label', label);
  return parent.appendChild(el);
}

/** @param {Element} parent @param {string} tag @param {Record<string, string|number>} attrs */
function _svg(parent, tag, attrs) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return parent.appendChild(el);
}

function _build(/** @type {boolean} */ v2) {
  const host = document.createElement('div');
  host.id = ID;
  host.className = v2 ? `${ID} rf-v2` : ID;
  host.tabIndex = -1;
  host.setAttribute('role', 'dialog');
  host.setAttribute('aria-label', tri('Отдых', 'Rest', 'Ξεκούραση'));

  const ring = _el(host, 'button', 'rf-ring', tri('Свернуть отсчёт', 'Minimise countdown', 'Ελαχιστοποίηση'));
  _el(ring, 'span', 'rf-glow');
  _el(ring, 'span', 'rf-glow rf-glow-over');
  if (v2) _el(ring, 'span', 'rf-breath');
  const svg = _svg(ring, 'svg', { viewBox: '0 0 300 300', 'aria-hidden': 'true' });
  for (let i = 0; i < TICKS; i++) {
    const g = _svg(svg, 'g', { transform: `rotate(${i * 6} 150 150)` });
    _svg(g, 'rect', { class: 'rf-tick', x: 149, y: 16, width: 2, height: 12, rx: 1 });
  }
  if (v2) {
    const center = _el(ring, 'span', 'rf-center');
    _el(center, 'span', 'rf-num').setAttribute('aria-hidden', 'true');
    _el(center, 'span', 'rf-breath-cue').setAttribute('aria-hidden', 'true');
  } else {
    _el(ring, 'span', 'rf-num').setAttribute('aria-hidden', 'true');
  }

  const info = _el(host, 'div', 'rf-info');
  _el(info, 'div', 'rf-name');
  _el(info, 'div', 'rf-set');

  const actions = _el(host, 'div', 'rf-actions');
  _el(actions, 'button', 'rf-btn rf-plus', t('island.add_rest_15')).textContent = '+15';
  if (v2) {
    const breathBtn = _el(
      actions,
      'button',
      'rf-breath-btn',
      tri('Ритм дыхания 4–2–6', '4–2–6 breathing pacer', 'Ρυθμός αναπνοής 4–2–6')
    );
    breathBtn.textContent = '4·2·6';
  }
  _el(actions, 'button', 'rf-btn rf-skip');
  return host;
}

/** Проставить стартовый FLIP-вектор от Динамического Острова (без layout-свойств). */
function _syncOrigin(/** @type {HTMLElement} */ host) {
  const clear = () => {
    host.style.removeProperty('--rf-from-x');
    host.style.removeProperty('--rf-from-y');
    host.style.removeProperty('--rf-from-sx');
    host.style.removeProperty('--rf-from-sy');
  };
  if (_reducedMotion()) {
    clear();
    return;
  }
  const island = document.getElementById('dynamic-island');
  const morph = islandMorphFromRects(island?.getBoundingClientRect(), host.getBoundingClientRect());
  if (!morph) {
    clear();
    return;
  }
  host.style.setProperty('--rf-from-x', `${morph.dx}px`);
  host.style.setProperty('--rf-from-y', `${morph.dy}px`);
  host.style.setProperty('--rf-from-sx', String(morph.sx));
  host.style.setProperty('--rf-from-sy', String(morph.sy));
}

function _paintBreathCue() {
  const cue = $('.rf-breath-cue');
  if (!cue) return;
  if (!_host || _host.dataset.breath !== 'on' || _host.dataset.phase === 'over' || _reducedMotion()) {
    cue.textContent = '';
    return;
  }
  const { phase, rem } = breathPhase((Date.now() - _breathStart) / 1000);
  const word =
    phase === 'inhale'
      ? tri('Вдох', 'Inhale', 'Εισπνοή')
      : phase === 'hold'
        ? tri('Пауза', 'Hold', 'Παύση')
        : tri('Выдох', 'Exhale', 'Εκπνοή');
  cue.textContent = `${word} · ${rem}`;
}

function _setBreath(/** @type {boolean} */ on) {
  if (!_host) return;
  clearInterval(_breath);
  _host.dataset.breath = on ? 'on' : 'off';
  const btn = $('.rf-breath-btn');
  if (btn) btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  if (!on || _host.dataset.phase === 'over' || _reducedMotion()) {
    _paintBreathCue();
    return;
  }
  _breathStart = Date.now();
  _paintBreathCue();
  _breath = setInterval(_paintBreathCue, 500);
}

/** Кинетический импульс кольца на +15 (ретриггер через getAnimations, без offsetWidth). */
function _kickRing() {
  const ring = $('.rf-ring');
  if (!ring || _reducedMotion()) return;
  if (!ring.classList.contains('is-kick')) {
    ring.classList.add('is-kick');
    return;
  }
  ring.getAnimations?.().forEach((a) => {
    a.cancel();
    a.play();
  });
}

function _paintNext() {
  const nx = State.plan?.find(isPending);
  const i = nx ? nx.sets.findIndex((/** @type {any} */ s) => !s.done) : -1;
  $('.rf-name').textContent = nx ? islandLabel(nx) : '';
  $('.rf-set').textContent = i < 0 ? '' : [`${i + 1}/${nx.sets.length}`, nextSetLine(nx, t)].filter(Boolean).join(' · ');
}

/** @param {'rest'|'last'|'over'} phase */
function _setPhase(phase) {
  if (!_host || _host.dataset.phase === phase) return;
  _host.dataset.phase = phase;
  $('.rf-plus').hidden = phase === 'over';
  const breathBtn = $('.rf-breath-btn');
  if (breathBtn) breathBtn.hidden = phase === 'over';
  $('.rf-skip').textContent = phase === 'over' ? tri('Закрыть', 'Close', 'Κλείσιμο') : tri('Пропустить', 'Skip', 'Παράλειψη');
  if (_v2 && phase === 'over') {
    clearInterval(_breath);
    _paintBreathCue();
  }
}

/** @param {number} secs @param {number} max @param {boolean} [starting] новый отдых при открытом экране */
export function tick(secs, max, starting = false) {
  if (!_host) return;
  clearInterval(_over);
  if (starting) _paintNext();
  _setPhase(restPhase(secs));
  $('.rf-num').textContent = fmtRest(secs);
  const first = TICKS - litTicks(secs, max);
  _host.querySelectorAll('.rf-tick').forEach((el, i) => {
    el.classList.toggle('is-off', i < first);
    el.classList.toggle('is-now', i === first);
    el.classList.toggle('is-near', i === first + 1 || i === first + 2);
  });
}

/** Время вышло само: перебор вверх. @param {number} end epoch-ms */
export function overrun(end) {
  if (!_host) return;
  clearInterval(_over);
  _setPhase('over');
  const paint = () => {
    if (_host) $('.rf-num').textContent = `+${fmtRest(Math.floor((Date.now() - end) / 1000))}`;
  };
  paint();
  _over = setInterval(paint, 1000);
}

/** Свернуть в остров; отдых идёт дальше. */
export function close() {
  const host = _host;
  if (!host) return;
  const v2 = _v2;
  clearInterval(_over);
  clearInterval(_breath);
  _host = null;
  _v2 = false;
  // @ts-ignore
  window.Nav?.unregisterOverlay(ID);
  host.style.transition = host.style.transform = '';
  if (v2) _syncOrigin(host);
  host.classList.replace('is-in', 'is-out');
  setTimeout(() => host.remove(), v2 ? EXIT_CLEANUP_MS : 140);
}

/** Свайп вниз (+ velocity fling при v2): захват после порога 8px, чтобы тап по кольцу жил. */
function _wireSwipe(/** @type {HTMLElement} */ host, /** @type {boolean} */ v2) {
  let id = -1, y0 = 0, dy = 0, drag = false;
  /** @type {{ t: number, y: number }[]} */
  let trail = [];
  host.addEventListener('pointerdown', (e) => {
    if (id !== -1) return;
    id = e.pointerId; y0 = e.clientY; dy = 0; drag = false;
    if (v2) trail = [{ t: e.timeStamp, y: e.clientY }];
  });
  host.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    dy = Math.max(0, e.clientY - y0);
    if (v2) {
      trail.push({ t: e.timeStamp, y: e.clientY });
      while (trail.length > 2 && e.timeStamp - trail[0].t > 100) trail.shift();
    }
    if (!drag && dy > 8) {
      drag = true;
      host.style.transition = 'none';
      try { host.setPointerCapture(id); } catch { /* указатель снят */ }
    }
    if (drag) {
      if (v2) {
        const { ty, scale } = swipeDragTransform(dy, host.clientHeight);
        host.style.transform = `translate3d(0, ${ty}px, 0) scale(${scale})`;
      } else {
        host.style.transform = `translateY(${dy}px)`;
      }
    }
  });
  const end = (/** @type {PointerEvent} */ e) => {
    if (e.pointerId !== id) return;
    id = -1;
    let dismiss = false;
    if (drag && e.type === 'pointerup') {
      if (v2) {
        const first = trail[0] || { t: e.timeStamp, y: e.clientY };
        const dt = e.timeStamp - first.t;
        const velocity = dt > 0 ? (e.clientY - first.y) / dt : 0;
        dismiss = shouldDismissSwipe(dy, velocity, SWIPE_CLOSE_PX);
      } else {
        dismiss = dy >= SWIPE_CLOSE_PX;
      }
    }
    if (dismiss) close();
    else host.style.transition = host.style.transform = '';
  };
  host.addEventListener('pointerup', end);
  host.addEventListener('pointercancel', end);
  // Клик после протяжки — хвост жеста, не тап.
  host.addEventListener('click', (e) => {
    if (drag) e.stopPropagation();
    drag = false;
  }, true);
}

/** @param {() => { secs: number, max: number } | null} now null — отдых уже кончился */
export async function open(now) {
  await ensureCss('css/rest-full.css');
  const cur = now();
  if (!cur || _host) return;
  const v2 = flag('rest-fullscreen-v2');
  _v2 = v2;
  const host = (_host = _build(v2));
  _paintNext();
  tick(cur.secs, cur.max);
  if (v2) _setBreath(_readBreathPref());
  _wireSwipe(host, v2);
  host.addEventListener('click', (e) => {
    const el = /** @type {Element} */ (e.target);
    const timer = /** @type {any} */ (window).RestTimer;
    if (el.closest('.rf-plus')) {
      timer?.addTime(15);
      if (v2) {
        haptic([12]);
        _kickRing();
      }
    } else if (v2 && el.closest('.rf-breath-btn')) {
      const next = host.dataset.breath !== 'on';
      _saveBreathPref(next);
      _setBreath(next);
      haptic([8]);
    } else if (host.dataset.phase === 'over' || el.closest('.rf-ring')) {
      close();
    } else if (el.closest('.rf-skip')) {
      close(); // раньше stop(): пропуск не должен показать перебор
      timer?.tapSkip();
    }
  });
  document.body.appendChild(host);
  if (v2) _syncOrigin(host);
  // @ts-ignore
  window.Nav?.registerOverlay({ id: ID, el: host, close });
  host.focus({ preventScroll: true });
  requestAnimationFrame(() => host.classList.add('is-in'));
}
