// @ts-check
/** Rive-панда пустого главного экрана (флаг `panda-rive`): вместо видео, при сбое видео возвращается. */
import { listenerGroup } from './shared/utils.js';

/**
 * @param {HTMLElement} wrap `.empty-dash-mascot-wrap`
 * @param {(host: HTMLElement, opts: object) => Promise<any>} [attach] подмена для тестов
 * @returns {Promise<boolean>} true — Rive на экране (или экран уже ушёл), false — нужен прежний маскот
 */
export async function mountHomePanda(wrap, attach) {
  const stage = /** @type {HTMLElement|null} */ (wrap.querySelector('.empty-dash-mascot'));
  if (!stage) return false;
  const old = /** @type {HTMLElement[]} */ ([...stage.children]);
  const sound = /** @type {HTMLElement|null} */ (wrap.querySelector('.mascot-sound-btn'));
  const setOld = (on) => {
    for (const el of old) el.style.display = on ? '' : 'none';
    if (sound) sound.style.display = on ? '' : 'none';
  };
  setOld(false);
  const nav = listenerGroup();
  try {
    const run = attach ?? (await import('./shared/panda-rive.js')).attachPandaRive;
    const ctrl = await run(wrap, { stageContainer: stage, fallbackSize: 160, onDestroy: () => nav.release() });
    if (!wrap.isConnected) {
      ctrl.destroy();
      return true;
    }
    for (const el of old) el.remove();
    // Экраны прячутся через opacity: IntersectionObserver ухода не видит.
    const follow = (id) => (id === 's-home' ? ctrl.resume() : ctrl.pause());
    nav.add('ap-nav-change', (e) => follow(/** @type {CustomEvent} */ (e).detail?.id));
    follow(document.querySelector('.screen.active')?.id || 's-home');
    window.dispatchEvent(new CustomEvent('ap-mascot-video'));
    return true;
  } catch (err) {
    nav.release();
    console.warn('[HomePanda] Rive failed, back to video:', err);
    setOld(true);
    return false;
  }
}
