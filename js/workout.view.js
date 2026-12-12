// @ts-check
/* ════════════════════════════════════════════════════════
   workout.view.js — barrel
   Re-exports all public API from sub-modules.
   ════════════════════════════════════════════════════════ */

import { Timer } from './timer.js';
import { RestTimer } from './rest-timer.js'; // eslint-disable-line no-unused-vars
import { State, persistSession, tryRestoreSession, loadKeepAwakeSetting } from './workout.store.js';
import { startWakeLockSession } from './features/wake-lock.js';
import { rescueStaleSession } from './stale-session.store.js';
import { showRescueToast, rescueOverdueSession, cleanupAfterRescue } from './workout.view/stale-rescue.js';
import { listenerGroup } from './shared/utils.js';

import { 
  renderSelect, renderActive, renderExerciseCard, renderSetRow, renderFocusMode, _renderCoreSection
} from './workout.view/render.js';

import { initDragNumbers } from './ui/drag-number.js';

import {
  openPlanEditor, _switchPlanTab, _switchPlanWeek, _setPlanSearch, _loadPreset,
  _closePlanEditor, toggleChecklist, _savePlanAndClose, _updatePlanName, _updatePlanTag, _adjustPlan,
  _addPlanEx, _deletePlanEx, openExercisePickerModal, openReplaceExModal,
} from './workout.view/modals.js';

import {
  selectType, stepWeight, stepReps, setWeight, setReps, editVal, commitVal, toggleSet, toggleCard,
  openCustomWorkoutModal, showExerciseMenu, _createNewCustomWorkout, _editCustomWorkout, _deleteCustomWorkout,
  _startCustomWorkout, _closeCustomWorkoutModal, addSet, smartCopy, smartCoach, skipExerciseToday, _unskipExercise,
  completeSession, cancelSession, _toggleUnilateral, _toggleWarmup, _toggleBW, _toggleWeek, _addLiveExercise, _toggleCoreItem, _addCoreItem,
  _removeCoreItem, _openFocus, _closeFocus, _focusNext, _focusPrev, jumpToNextExercise,
  _focusStepW, _focusStepR, _focusCompleteSet, _initFocusLongPress,
} from './workout.view/handlers.js';
import './workout.view/swap-quick.js';

/* ── Public API (window.Workout) ── */

/** One stale-session sweeper for the page; 0 = not running. */
let _staleTimer = 0;
/** @type {ReturnType<typeof listenerGroup> | null} */
let _staleNavOn = null;

function _stopStaleCleanup() {
  if (!_staleTimer) return;
  clearInterval(_staleTimer);
  _staleTimer = 0;
}

function _startStaleCleanup() {
  if (_staleTimer) return;
  _staleTimer = setInterval(() => {
    if (State.phase === 'active' && Date.now() - (State.startedAt || 0) > 12 * 3600000) {
      // UX-1b: в журнал без диалога и один раз — сторож снимается до записи.
      _stopStaleCleanup();
      rescueOverdueSession();
    }
  }, 8000);
  if (_staleNavOn) return;
  _staleNavOn = listenerGroup();
  _staleNavOn.add('ap-nav-change', (e) => {
    const id = /** @type {CustomEvent} */ (e).detail?.id;
    if (id && id !== 's-train') _stopStaleCleanup();
  });
}

/**
 * Initialize and load the workout view.
 * @returns {Promise<boolean>} — true if a session was restored
 */
export async function load() {
  const screen = document.getElementById('s-train');
  if (!screen) return false;

  // No local unhandledrejection listener here: the app's only boundary lives in
  // js/boot.js and classifies rejections via isBenignRejection. A per-screen one
  // re-registered on every load() leaked, and re-logged rejections the boundary
  // had deliberately suppressed — preventDefault does not stop other listeners.

  _startStaleCleanup();

  // UX-1b: протухший снимок (> 4 ч с последнего касания) — в журнал, а не в корзину.
  let rescued = null;
  try {
    rescued = await rescueStaleSession();
  } catch {
    // Снимок вернулся в localStorage — следующая загрузка повторит.
  }
  const restored = tryRestoreSession();
  if (restored) {
    Timer.restore();
    Timer.start((sec) => {
      const el = document.getElementById('session-timer-val');
      if (el) el.textContent = Timer.fmt(sec);
    });
    // UX-2a: восстановленная сессия тоже держит экран (раньше — только selectType).
    loadKeepAwakeSetting()
      .catch(() => 'on')
      .then((v) => startWakeLockSession(v !== 'off'));
    await renderActive();
    window.Toast?.show('Session restored', 'info');
    return true;
  }
  // AUD-L01: сессия спасена или жила только в памяти без снимка — мертва;
  // та же уборка, что у сторожа 12 ч, иначе остров, wake lock и таймер живут.
  if (rescued || State.phase === 'active') cleanupAfterRescue();
  await renderSelect();
  showRescueToast(rescued);
  return false;
}

export const Workout = {
  load,
  renderSelect,
  renderActive,
  selectType,
  openPlanEditor,
  openCustomWorkoutModal,
  showExerciseMenu,
  _loadPreset,
  _closePlanEditor,
  _savePlanAndClose,
  _switchPlanTab,
  _switchPlanWeek,
  _setPlanSearch,
  _updatePlanName,
  _updatePlanTag,
  _adjustPlan,
  _addPlanEx,
  _deletePlanEx,
  _createNewCustomWorkout,
  _editCustomWorkout,
  _deleteCustomWorkout,
  _startCustomWorkout,
  _closeCustomWorkoutModal,
  toggleChecklist,
  stepWeight,
  stepReps,
  setWeight,
  setReps,
  editVal,
  commitVal,
  toggleSet,
  toggleCard,
  addSet,
  smartCopy,
  smartCoach,
  skipExerciseToday,
  _unskipExercise,
  completeSession,
  cancelSession,
  openReplaceExModal,
  _toggleUnilateral,
  _toggleBW,
  _toggleWarmup,
  _toggleWeek,
  _addLiveExercise,
  _toggleCoreItem,
  _addCoreItem,
  _removeCoreItem,
  _openFocus,
  _closeFocus,
  _focusNext,
  _focusPrev,
  _focusStepW,
  _focusStepR,
  _focusCompleteSet,
  _initFocusLongPress,
  jumpToNextExercise,
  _renderCoreSection,
};

// Expose to window
// @ts-ignore
window.Workout = Workout;

// Named re-exports for module users
export {
  renderSelect, renderActive, renderExerciseCard, renderSetRow, renderFocusMode,
  initDragNumbers,
  openPlanEditor, _switchPlanTab, _switchPlanWeek, _setPlanSearch, _loadPreset,
  _closePlanEditor, toggleChecklist, _savePlanAndClose, _updatePlanName, _updatePlanTag, _adjustPlan,
  _addPlanEx, _deletePlanEx, openExercisePickerModal, openReplaceExModal,
  selectType, stepWeight, stepReps, setWeight, setReps, editVal, commitVal, toggleSet, toggleCard,
  openCustomWorkoutModal, showExerciseMenu, _createNewCustomWorkout, _editCustomWorkout, _deleteCustomWorkout,
  _startCustomWorkout, _closeCustomWorkoutModal, addSet, smartCopy, smartCoach, skipExerciseToday, _unskipExercise,
  completeSession, cancelSession, _toggleUnilateral, _toggleWarmup, _toggleBW, _toggleWeek, _addLiveExercise, _toggleCoreItem, _addCoreItem,
  _removeCoreItem, _openFocus, _closeFocus, _focusNext, _focusPrev, jumpToNextExercise,
  _focusStepW, _focusStepR, _focusCompleteSet, _initFocusLongPress, _renderCoreSection
};
