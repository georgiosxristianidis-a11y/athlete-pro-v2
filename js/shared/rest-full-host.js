// @ts-check
/**
 * REST-FULL: проводка между островом и ленивым экраном rest-full.js.
 * Помнит расчётный конец отдыха и решает, что значит stopTimer: ноль или пропуск.
 */
import { flag } from '../flags.js';
import { ranOut } from './rest-full-math.js';

/**
 * @param {() => { secs: number, max: number } | null} now null — отдых не идёт
 * @param {() => void} fallback экран не загрузился — прежняя карточка острова
 */
export function createRestFull(now, fallback) {
  /** @type {typeof import('./rest-full.js') | null} */
  let view = null;
  let end = 0; // epoch-ms
  let lastMax = 0;
  let closing = false;

  function open() {
    import('./rest-full.js')
      .then((m) => {
        view = m;
        return m.open(now);
      })
      .catch(() => {
        if (now()) fallback();
      });
  }

  /** @param {number} secs @param {number} max @param {boolean} starting */
  function tick(secs, max, starting) {
    // Конец двигает только «+N»: max растёт вместе с ним.
    end = starting ? Date.now() + secs * 1000 : end + (max - lastMax) * 1000;
    lastMax = max;
    if (starting) closing = false;
    view?.tick(secs, max, starting);
    if (starting && flag('rest-fullscreen') && flag('rest-fullscreen-auto')) open();
  }

  /**
   * Звать, пока отдых ещё активен: stopTimer зовут и ноль, и пропуск — перебор только после нуля.
   * Закрытие отложено: новый подход сперва снимает старый отдых, потом стартует.
   */
  function stop() {
    if (!view) return;
    const cur = now();
    if (cur && ranOut(cur.secs, end, Date.now())) {
      view.overrun(Math.min(end, Date.now()));
      return;
    }
    closing = true;
    queueMicrotask(() => {
      if (closing) view?.close();
    });
  }

  return { open, tick, stop, close: () => view?.close() };
}
