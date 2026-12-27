// @ts-check
/* ═══════════════════════════════════════════════════════════════════════════
   workout.view/ledger-duel.js — «Счёт», вариант A: дуэль за бамбук
   (флаг 'summ-ledger-duel', выбор Gio 27.12). Панда сверху, «Ты : Я», деление
   бамбука на каждый подход, затем вердикт. Легаси-плашка живёт в summary.js.
   ═══════════════════════════════════════════════════════════════════════════ */

import { esc, listenerGroup } from '../shared/utils.js';
import { t } from '../locale.store.js';

/** Выше этого числа деления тоньше пальца — одна сплошная полоса. */
export const MAX_PIPS = 20;
const STEP_MS = 220;
const FILL_BUDGET_MS = 1800;
const POKE_MS = 1600;
const POKE_MOODS = ['squint_watch', 'judge', 'watch'];

/** @param {number} sets */
export function pipCount(sets) {
  return sets > MAX_PIPS ? 1 : Math.max(0, sets);
}

/** Шаг заполнения: длинная тренировка не растягивает анимацию. @param {number} pips */
export function stepMs(pips) {
  return Math.min(STEP_MS, Math.round(FILL_BUDGET_MS / Math.max(1, pips)));
}

/**
 * @param {number} sets
 * @param {string} verdict
 * @returns {string}
 */
export function duelMarkup(sets, verdict) {
  const side = (who, unit) => `
      <div class="summ-duel-side">
        <span class="summ-duel-lbl">${esc(t(who))} · ${esc(t(unit))}</span>
        <span class="summ-duel-num">0</span>
      </div>`;
  return `
    <div class="summ-duel" data-sets="${Number(sets)}">
      <button class="summ-duel-panda" type="button" aria-label="${esc(t('mascot.poke'))}"></button>
      <div class="summ-duel-score">
        ${side('mascot.ledger_you', 'mascot.ledger_sets')}
        <span class="summ-duel-sep">:</span>
        ${side('mascot.ledger_me', 'mascot.ledger_bamboo')}
      </div>
      <div class="summ-duel-pips" aria-hidden="true">${'<span class="summ-duel-pip"><i></i></span>'.repeat(pipCount(sets))}</div>
      <div class="summ-duel-verdict">${esc(verdict)}</div>
    </div>`;
}

/**
 * Оживляет карточку: атлас панды, счёт, тап. Мимика локальная — шина emitMood
 * бьёт по всем пандам сразу, поэтому listenGlobalBus: false.
 * @param {HTMLElement} root
 * @param {boolean} won  рекорд был — панда в конце ликует
 * @returns {() => void}  снять таймеры, слушатели и видео
 */
export function wireDuel(root, won) {
  const card = /** @type {HTMLElement|null} */ (root.querySelector('.summ-duel'));
  if (!card) return () => {};
  const sets = Number(card.dataset.sets) || 0;
  const host = /** @type {HTMLElement} */ (card.querySelector('.summ-duel-panda'));
  const nums = card.querySelectorAll('.summ-duel-num');
  const pips = card.querySelectorAll('.summ-duel-pip');
  const verdict = card.querySelector('.summ-duel-verdict');
  const rest = won ? 'cheer' : 'chew';

  let dead = false;
  let done = false;
  let atlas = /** @type {any} */ (null);
  /** @type {any[]} */
  const timers = [];
  let pokeTimer = /** @type {any} */ (0);
  let pokes = 0;

  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const setNums = (n) => {
    for (const el of nums) el.textContent = String(n);
  };
  const mood = (id) => atlas?.set(id, { force: true });

  function finish() {
    done = true;
    setNums(sets);
    verdict?.classList.add('on');
    mood(rest);
  }

  function run() {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      for (const p of pips) p.classList.add('on');
      finish();
      return;
    }
    const step = stepMs(pips.length);
    pips.forEach((pip, i) =>
      later(() => {
        pip.classList.add('on');
        setNums(sets > MAX_PIPS ? sets : i + 1);
      }, i * step)
    );
    later(finish, pips.length * step + STEP_MS);
  }

  // Карточка стоит внизу шторки: счёт стартует, когда до неё долистали.
  const io =
    typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(
          (entries) => {
            if (!entries.some((e) => e.isIntersecting)) return;
            io?.disconnect();
            run();
          },
          { threshold: 0.6 }
        )
      : null;
  if (io) io.observe(card);
  else run();

  const hostOn = listenerGroup(host);
  hostOn.add('click', () => {
    mood(POKE_MOODS[pokes++ % POKE_MOODS.length]);
    clearTimeout(pokeTimer);
    pokeTimer = setTimeout(() => mood(done ? rest : 'chew'), POKE_MS);
  });

  // Без сети атласа нет — счёт остаётся, пустое место под панду убираем.
  import('../shared/panda-atlas.js')
    .then(async (mod) => {
      const manifest = await mod.loadPandaAtlasManifest();
      if (dead) return;
      atlas = mod.attachPandaAtlas(host, manifest, { listenGlobalBus: false, minDwellMs: 0 });
      if (done) mood(rest);
    })
    .catch(() => {
      host.hidden = true;
    });

  return () => {
    if (dead) return;
    dead = true;
    for (const id of timers) clearTimeout(id);
    clearTimeout(pokeTimer);
    io?.disconnect();
    hostOn.release();
    atlas?.destroy();
  };
}
