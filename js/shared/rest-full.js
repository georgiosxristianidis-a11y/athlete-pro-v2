// @ts-check
/**
 * REST-FULL (флаг rest-fullscreen): полноэкранный отсчёт отдыха, грузится лениво.
 * Время ведёт rest-timer, тики отдаёт остров; перебор после нуля считает экран.
 * Узлы создаются один раз на открытие, тик меняет только текст и классы.
 */
import { State, isPending } from '../workout.store.js';
import { t, tri } from '../locale.store.js';
import { islandLabel } from './exercise-shorthand.js';
import { nextSetLine } from './rest-next-set.js';
import { ensureCss } from './lazy-css.js';
import { SWIPE_CLOSE_PX } from './sheet.js';
import { fmtRest, restPhase, litTicks, TICKS } from './rest-full-math.js';

const ID = 'rest-full';
/** @type {HTMLElement|null} */
let _host = null;
/** @type {ReturnType<typeof setInterval>|undefined} */
let _over;

const $ = (/** @type {string} */ s) => /** @type {HTMLElement} */ (_host?.querySelector(s));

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

function _build() {
  const host = document.createElement('div');
  host.className = host.id = ID;
  host.tabIndex = -1;
  host.setAttribute('role', 'dialog');
  host.setAttribute('aria-label', tri('Отдых', 'Rest', 'Ξεκούραση'));
  const ring = _el(host, 'button', 'rf-ring', tri('Свернуть отсчёт', 'Minimise countdown', 'Ελαχιστοποίηση'));
  _el(ring, 'span', 'rf-glow');
  _el(ring, 'span', 'rf-glow rf-glow-over');
  const svg = _svg(ring, 'svg', { viewBox: '0 0 300 300', 'aria-hidden': 'true' });
  for (let i = 0; i < TICKS; i++) {
    const g = _svg(svg, 'g', { transform: `rotate(${i * 6} 150 150)` });
    _svg(g, 'rect', { class: 'rf-tick', x: 149, y: 16, width: 2, height: 12, rx: 1 });
  }
  _el(ring, 'span', 'rf-num').setAttribute('aria-hidden', 'true');
  const info = _el(host, 'div', 'rf-info');
  _el(info, 'div', 'rf-name');
  _el(info, 'div', 'rf-set');
  const actions = _el(host, 'div', 'rf-actions');
  _el(actions, 'button', 'rf-btn rf-plus', t('island.add_rest_15')).textContent = '+15';
  _el(actions, 'button', 'rf-btn rf-skip');
  return host;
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
  $('.rf-skip').textContent = phase === 'over' ? tri('Закрыть', 'Close', 'Κλείσιμο') : tri('Пропустить', 'Skip', 'Παράλειψη');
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
  clearInterval(_over);
  _host = null;
  // @ts-ignore
  window.Nav?.unregisterOverlay(ID);
  host.style.transition = host.style.transform = '';
  host.classList.replace('is-in', 'is-out');
  setTimeout(() => host.remove(), 140);
}

/** Захват только после порога: иначе тап по кольцу потерял бы click. */
function _wireSwipe(/** @type {HTMLElement} */ host) {
  let id = -1, y0 = 0, dy = 0, drag = false;
  host.addEventListener('pointerdown', (e) => {
    if (id !== -1) return;
    id = e.pointerId; y0 = e.clientY; dy = 0; drag = false;
  });
  host.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    dy = Math.max(0, e.clientY - y0);
    if (!drag && dy > 8) {
      drag = true;
      host.style.transition = 'none';
      try { host.setPointerCapture(id); } catch { /* указатель снят */ }
    }
    if (drag) host.style.transform = `translateY(${dy}px)`;
  });
  const end = (/** @type {PointerEvent} */ e) => {
    if (e.pointerId !== id) return;
    id = -1;
    if (drag && e.type === 'pointerup' && dy >= SWIPE_CLOSE_PX) close();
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
  const host = (_host = _build());
  _paintNext();
  tick(cur.secs, cur.max);
  _wireSwipe(host);
  host.addEventListener('click', (e) => {
    const el = /** @type {Element} */ (e.target);
    const timer = /** @type {any} */ (window).RestTimer;
    if (el.closest('.rf-plus')) timer?.addTime(15);
    else if (host.dataset.phase === 'over' || el.closest('.rf-ring')) close();
    else if (el.closest('.rf-skip')) {
      close(); // раньше stop(): пропуск не должен показать перебор
      timer?.tapSkip();
    }
  });
  document.body.appendChild(host);
  // @ts-ignore
  window.Nav?.registerOverlay({ id: ID, el: host, close });
  host.focus({ preventScroll: true });
  requestAnimationFrame(() => host.classList.add('is-in'));
}
