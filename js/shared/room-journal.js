/* ==========================================================================
   room-journal.js — ROOM-JOURNAL (флаг room-journal, решение Gio 17.12):
   строка «Журнал тренировок» во вкладке «Профиль» Athlete Room.
   home-feed-a прячет «Недавние → Все» на Главной — без этой строки журнал
   оставался только за днём календаря Stats. Вынесено из athlete-room.js:
   гигант на потолке file-size-ratchet.
   ========================================================================== */
import { esc } from './utils.js';
import { getLang, tri } from '../locale.store.js';
import { on } from '../events.js';

// Комната — оверлей: закрываем её до перехода, иначе журнал окажется под ней.
on('ar:openJournal', () => {
  window.AthleteRoom?.close();
  window.Nav?.go('s-journal');
});

/**
 * Число и дата — из уже прочитанных тренировок контекста комнаты, второго
 * чтения базы нет.
 * @param {Array<{timestamp?: number}>} workouts
 * @returns {string}
 */
export function journalRowHtml(workouts = []) {
  const last = workouts.reduce((m, w) => Math.max(m, Number(w?.timestamp) || 0), 0);
  const sub = last
    ? `${workouts.length} · ${tri('последняя', 'last', 'τελευταία')} ${new Date(last).toLocaleDateString(getLang(), { day: 'numeric', month: 'short' })}`
    : tri('Пока пусто', 'Nothing logged yet', 'Τίποτα ακόμα');
  return `<button type="button" class="ar-journal-row" data-action="ar:openJournal">
    <span class="ar-journal-text">
      <span class="ar-journal-title">${esc(tri('Журнал тренировок', 'Workout log', 'Ημερολόγιο προπονήσεων'))}</span>
      <span class="ar-journal-sub">${esc(sub)}</span>
    </span>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" width="18" height="18" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
  </button>`;
}
