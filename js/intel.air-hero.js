// @ts-check
/**
 * intel.air-hero.js — P.A.N.D.A. Core AIR ×2 (B1 + T4 · 60/30/10) 140px Hero,
 * Sculptural KPI Pair, ACWR/Readiness Formula & Zones Explainer, and B1 Segmented Control.
 *
 * Contracts:
 *  - 0 raw innerHTML (strictly DOM APIs).
 *  - 0 DB.* calls, 0 static panda-rig import (lazy import only).
 *  - Generation-token guarded mount (`beginCoreMount` / `isCoreMountCurrent`) so fast
 *    navigation off `s-intel` during async asset loading can never leak a 2nd WebGL context.
 */
import { getLang, isRu } from './locale.store.js';
import { haptic, listenerGroup } from './shared/utils.js';
import { flag } from './flags.js';
import { pauseFabMascot } from './shared/mascot-host.js';
import {
  SEG_KEYS,
  airCopy,
  acwrPinPercent,
  acwrZone,
  beginCoreMount,
  isCoreMountCurrent,
  attachCoreRigController,
  getCoreRigCtrl,
  getHeroUiState,
  setHeroUiState,
  schedulePeekHide,
  clearPeekHide,
} from './intel.air.js';

const HOLD_KPI_MS = 320;
const HOLD_SEG_MS = 360;
const MOVE_CANCEL_PX = 9;

/**
 * Mount the 140px · 1:1 Hero + Sculptural Big Numbers + Tap/Hold Formula Explainer +
 * B1 Sliding Glass Segmented Control + Action Preview Card into `mount`.
 * Uses strictly DOM APIs (0 innerHTML).
 *
 * @param {HTMLElement} mount
 * @param {import('./intel.engine.js').Readiness | null} data
 * @param {{
 *   onAction: (key: 'summary'|'biometrics'|'analyze'|'generate') => void,
 *   showB1Controls: boolean,
 * }} opts
 */
export async function mountB1Hero(mount, data, opts) {
  if (!mount) return;
  const gen = beginCoreMount();

  const L = airCopy();
  const ui = getHeroUiState();
  const screen = document.getElementById('s-intel');
  mount.closest('.intel-body')?.classList.add('has-air-hero');

  const noData = !data || data.confidence === 'none' || data.index == null;
  const indexVal = noData ? null : Math.max(0, Math.min(100, Math.round(data.index)));
  const acwrVal = Number.isFinite(data?.raw?.acwr) ? /** @type {number} */ (data.raw.acwr) : null;
  const cnsVal = Number.isFinite(data?.cns) ? Math.max(0, Math.min(100, Math.round(data.cns))) : null;
  const z = acwrZone(acwrVal);

  screen?.classList.toggle('is-nodata', noData);

  const root = document.createElement('div');
  root.className = 'intel-air-hero';

  // ── Hero Main Row: 140px Orb + Sculptural KPI Pair ──
  const mainRow = document.createElement('div');
  mainRow.className = 'intel-hero-main';

  const orbSlot = document.createElement('div');
  orbSlot.className = 'intel-hero-orb-slot';
  orbSlot.id = 'intel-hero-orb-slot';

  const halo = document.createElement('div');
  halo.className = 'intel-hero-halo';
  halo.setAttribute('aria-hidden', 'true');

  const geminiAura = document.createElement('div');
  geminiAura.className = 'intel-orb-gemini-aura intel-orb-gemini-aura--lg';
  geminiAura.setAttribute('aria-hidden', 'true');

  const spinRing = document.createElement('div');
  spinRing.className = 'intel-orb-thinking-spin intel-orb-thinking-spin--lg';
  spinRing.setAttribute('aria-hidden', 'true');

  const heroOrb = document.createElement('button');
  heroOrb.type = 'button';
  heroOrb.className = 'intel-hero-orb';
  heroOrb.id = 'intel-hero-orb';
  heroOrb.setAttribute('aria-label', L.orbLabel);

  const orbRing = document.createElement('span');
  orbRing.className = 'intel-orb-ring intel-orb-ring--lg';
  orbRing.setAttribute('aria-hidden', 'true');

  const orbMedia = document.createElement('span');
  orbMedia.className = 'intel-orb-media';

  const fallbackImg = document.createElement('img');
  fallbackImg.className = 'intel-orb-fallback';
  fallbackImg.src = 'assets/panda-rig/face-1x1-rest.webp';
  fallbackImg.alt = '';
  fallbackImg.setAttribute('aria-hidden', 'true');
  orbMedia.appendChild(fallbackImg);

  heroOrb.append(orbRing, orbMedia);
  orbSlot.append(halo, geminiAura, spinRing, heroOrb);

  // ── KPI Pair (Readiness + ACWR) ──
  const kpiPair = document.createElement('div');
  kpiPair.className = 'intel-kpi-pair';
  kpiPair.id = 'intel-kpi-pair';

  const readyBtn = document.createElement('button');
  readyBtn.type = 'button';
  readyBtn.className = 'intel-kpi-block';
  readyBtn.dataset.kpi = 'readiness';

  const rTop = document.createElement('div');
  rTop.className = 'intel-kpi-top';
  const rLbl = document.createElement('span');
  rLbl.className = 'intel-kpi-label';
  rLbl.textContent = L.kpiReady;
  const rTag = document.createElement('span');
  rTag.className = noData ? 'intel-kpi-tag is-muted' : 'intel-kpi-delta';
  const cnsWord = isRu() ? 'ЦНС' : getLang() === 'el' ? 'ΚΝΣ' : 'CNS';
  rTag.textContent = noData ? L.noDataReady : cnsVal != null ? `${cnsWord} ${cnsVal}%` : '';
  const rHelp = document.createElement('span');
  rHelp.className = 'intel-kpi-help';
  rHelp.setAttribute('aria-hidden', 'true');
  rHelp.textContent = '?';
  rTop.append(rLbl, rTag, rHelp);

  const rBig = document.createElement('div');
  rBig.className = 'intel-kpi-big';
  rBig.textContent = indexVal === null ? '—' : String(indexVal);
  if (indexVal !== null) {
    const pct = document.createElement('small');
    pct.textContent = '%';
    rBig.appendChild(pct);
  }
  readyBtn.append(rTop, rBig);

  const divider = document.createElement('div');
  divider.className = 'intel-kpi-divider';
  divider.setAttribute('aria-hidden', 'true');

  const acwrBtn = document.createElement('button');
  acwrBtn.type = 'button';
  acwrBtn.className = 'intel-kpi-block';
  acwrBtn.dataset.kpi = 'acwr';

  const aTop = document.createElement('div');
  aTop.className = 'intel-kpi-top';
  const aLbl = document.createElement('span');
  aLbl.className = 'intel-kpi-label';
  aLbl.textContent = L.kpiAcwr;
  const aTag = document.createElement('span');
  aTag.className = z === 'opt' ? 'intel-kpi-delta' : 'intel-kpi-tag';
  aTag.textContent =
    z === 'opt' ? L.acwrOpt : z === 'low' ? L.acwrLow : z === 'high' ? L.acwrHigh : L.noDataAcwr;
  const aHelp = document.createElement('span');
  aHelp.className = 'intel-kpi-help';
  aHelp.setAttribute('aria-hidden', 'true');
  aHelp.textContent = '?';
  aTop.append(aLbl, aTag, aHelp);

  const aBig = document.createElement('div');
  aBig.className = 'intel-kpi-big';
  aBig.textContent = acwrVal === null ? '—' : acwrVal.toFixed(2);
  acwrBtn.append(aTop, aBig);

  kpiPair.append(readyBtn, divider, acwrBtn);
  mainRow.append(orbSlot, kpiPair);

  // ── Expandable Formula & Zones Explainer Card ──
  const expCard = document.createElement('div');
  expCard.className = 'intel-explainer-card';
  expCard.id = 'intel-explainer-card';

  const expToggle = document.createElement('button');
  expToggle.type = 'button';
  expToggle.className = 'intel-insight-pill';
  expToggle.id = 'intel-btn-explainer';
  const insText = document.createElement('span');
  insText.className = 'intel-insight-text';
  const insBadge = document.createElement('span');
  insBadge.className = 'intel-insight-badge';
  expToggle.append(insText, insBadge);

  const expBody = document.createElement('div');
  expBody.className = 'intel-explainer-body';
  expBody.id = 'intel-explainer-body';
  expCard.append(expToggle, expBody);

  let selectedKpi = ui.selectedKpi;
  let explainerOpen = ui.explainerOpen;
  let selectedSeg = ui.selectedSeg;

  const syncUi = () => setHeroUiState({ selectedKpi, explainerOpen, selectedSeg });

  const renderExplainer = () => {
    readyBtn.classList.toggle('is-selected', selectedKpi === 'readiness');
    acwrBtn.classList.toggle('is-selected', selectedKpi === 'acwr');
    expCard.classList.toggle('is-open', explainerOpen);
    expToggle.setAttribute('aria-expanded', String(explainerOpen));
    expBody.hidden = !explainerOpen;
    insBadge.textContent = explainerOpen ? L.formulaHide : L.formulaShow;

    if (selectedKpi === 'acwr') {
      insText.textContent =
        z === 'opt'
          ? L.acwrInsightOpt
          : z === 'low'
            ? L.acwrInsightLow
            : z === 'high'
              ? L.acwrInsightHigh
              : L.acwrInsightNone;
    } else {
      insText.textContent =
        indexVal === null
          ? L.readyInsightNone
          : indexVal >= 65
            ? L.readyInsightOk
            : L.readyInsightLow;
    }

    expBody.replaceChildren();
    if (!explainerOpen) return;

    const inner = document.createElement('div');
    inner.className = 'intel-explainer-inner';

    if (selectedKpi === 'acwr') {
      const plain = document.createElement('p');
      plain.className = 'intel-exp-plain';
      plain.textContent = L.acwrPlain;
      const formula = document.createElement('div');
      formula.className = 'intel-exp-formula';
      formula.textContent = L.acwrFormula;

      const zones = document.createElement('div');
      zones.className = 'intel-exp-zones';
      for (const cls of ['intel-exp-zone--low', 'intel-exp-zone--opt', 'intel-exp-zone--high']) {
        const s = document.createElement('span');
        s.className = `intel-exp-zone ${cls}`;
        zones.appendChild(s);
      }
      const pinPct = acwrPinPercent(acwrVal);
      if (pinPct !== null) {
        const pin = document.createElement('span');
        pin.className = 'intel-exp-pin';
        pin.style.left = `${pinPct}%`;
        pin.title = `ACWR ${acwrVal?.toFixed(2)}`;
        zones.appendChild(pin);
      }

      const zLabels = document.createElement('div');
      zLabels.className = 'intel-exp-zone-labels';
      const zl1 = document.createElement('span');
      zl1.textContent = L.zLow;
      const zl2 = document.createElement('strong');
      zl2.textContent = L.zOpt;
      const zl3 = document.createElement('span');
      zl3.textContent = L.zHigh;
      zLabels.append(zl1, zl2, zl3);

      const foot = document.createElement('p');
      foot.className = 'intel-exp-foot';
      foot.textContent = L.acwrFoot;
      inner.append(plain, formula, zones, zLabels, foot);
    } else {
      const plain = document.createElement('p');
      plain.className = 'intel-exp-plain';
      plain.textContent = L.readyPlain;

      const weightsGrid = document.createElement('div');
      weightsGrid.className = 'intel-exp-weights';
      for (const w of L.readyWeights) {
        const rawPart = data?.parts?.[w.key];
        const ratio = Number.isFinite(rawPart) ? Math.max(0.04, Math.min(1, rawPart / 100)) : 0;
        const row = document.createElement('div');
        row.className = 'intel-exp-w-row';
        const top = document.createElement('span');
        top.className = 'intel-exp-w-top';
        const nameSpan = document.createElement('span');
        nameSpan.textContent = w.label;
        const pctB = document.createElement('strong');
        pctB.textContent = Number.isFinite(rawPart)
          ? `${Math.round(rawPart)} · ${w.pct}`
          : `${L.noDataLabel} · ${w.pct}`;
        top.append(nameSpan, pctB);

        const track = document.createElement('span');
        track.className = 'intel-exp-w-bar';
        const fill = document.createElement('span');
        fill.className = 'intel-exp-w-fill';
        fill.style.transform = `scaleX(${ratio.toFixed(3)})`;
        track.appendChild(fill);

        row.append(top, track);
        weightsGrid.appendChild(row);
      }

      const foot = document.createElement('p');
      foot.className = 'intel-exp-foot';
      foot.textContent = L.cnsFoot(cnsVal === null || noData ? '—' : `${cnsVal}%`);
      inner.append(plain, weightsGrid, foot);
    }

    expBody.appendChild(inner);
  };

  root.append(mainRow, expCard);

  // ── B1 Sliding Glass Segmented Control + Action Preview Card ──
  if (opts.showB1Controls) {
    const b1Controls = document.createElement('div');
    b1Controls.className = 'intel-b1-controls';

    const segTrack = document.createElement('div');
    segTrack.className = 'intel-seg-track';
    segTrack.setAttribute('role', 'tablist');
    segTrack.setAttribute('aria-label', L.segGroupLabel);

    const segThumb = document.createElement('div');
    segThumb.className = 'intel-seg-thumb';
    segTrack.appendChild(segThumb);

    const segButtons = SEG_KEYS.map((key, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'intel-seg-item';
      btn.setAttribute('role', 'tab');
      btn.dataset.segIdx = String(idx);
      btn.dataset.segKey = key;
      btn.textContent = L.segs[key].tab;
      segTrack.appendChild(btn);
      return btn;
    });

    const actionCard = document.createElement('div');
    actionCard.className = 'intel-b1-card';
    const cardCopy = document.createElement('div');
    cardCopy.className = 'intel-b1-copy';
    const cardEyebrow = document.createElement('div');
    cardEyebrow.className = 'intel-b1-eyebrow';
    const cardTitle = document.createElement('div');
    cardTitle.className = 'intel-b1-title';
    const cardSub = document.createElement('div');
    cardSub.className = 'intel-b1-sub';
    cardCopy.append(cardEyebrow, cardTitle, cardSub);

    const launchBtn = document.createElement('button');
    launchBtn.type = 'button';
    launchBtn.className = 'intel-b1-cta';
    launchBtn.textContent = L.launch;
    actionCard.append(cardCopy, launchBtn);

    const peekToast = document.createElement('div');
    peekToast.className = 'intel-btn-peek-toast';
    peekToast.setAttribute('role', 'status');
    peekToast.hidden = true;
    const peekTop = document.createElement('div');
    peekTop.className = 'intel-btn-peek-top';
    const peekTitle = document.createElement('span');
    peekTitle.className = 'intel-btn-peek-title';
    const peekPill = document.createElement('span');
    peekPill.className = 'intel-btn-peek-pill';
    peekPill.textContent = L.holdBadge;
    peekTop.append(peekTitle, peekPill);
    const peekDesc = document.createElement('p');
    peekDesc.className = 'intel-btn-peek-desc';
    peekToast.append(peekTop, peekDesc);

    const hideSegPeek = () => {
      clearPeekHide();
      peekToast.classList.remove('is-open');
      peekToast.hidden = true;
    };

    const showSegPeek = (key) => {
      const cfg = L.segs[key];
      if (!cfg) return;
      peekTitle.textContent = `${cfg.tab} · ${cfg.eyebrow}`;
      peekDesc.textContent = cfg.peek;
      peekToast.hidden = false;
      peekToast.classList.add('is-open');
      peekToast.scrollIntoView?.({ block: 'nearest' });
      haptic(8);
      schedulePeekHide(hideSegPeek, 3400);
    };

    const applySeg = (idx) => {
      selectedSeg = idx;
      syncUi();
      const key = SEG_KEYS[idx] || 'summary';
      const cfg = L.segs[key];
      segThumb.style.transform = `translateX(${idx * 100}%)`;
      segButtons.forEach((b, i) => {
        const active = i === idx;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
      });
      cardEyebrow.textContent = cfg.eyebrow;
      cardTitle.textContent = cfg.title;
      cardSub.textContent = cfg.desc;
      launchBtn.dataset.segKey = key;
    };

    segButtons.forEach((btn, idx) => {
      const key = SEG_KEYS[idx];
      let tmr = 0;
      let held = false;
      let sx = 0;
      let sy = 0;
      const cancel = () => {
        clearTimeout(tmr);
        tmr = 0;
      };
      btn.addEventListener('pointerdown', (e) => {
        held = false;
        sx = e.clientX;
        sy = e.clientY;
        tmr = window.setTimeout(() => {
          tmr = 0;
          held = true;
          showSegPeek(key);
        }, HOLD_SEG_MS);
      });
      btn.addEventListener('pointermove', (e) => {
        if (tmr && Math.hypot(e.clientX - sx, e.clientY - sy) > MOVE_CANCEL_PX) cancel();
      });
      btn.addEventListener('pointerup', cancel);
      btn.addEventListener('pointercancel', () => {
        cancel();
        held = false;
      });
      btn.addEventListener('pointerleave', cancel);
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        if (!held) showSegPeek(key);
      });
      btn.addEventListener('click', (e) => {
        if (held) {
          e.preventDefault();
          held = false;
          return;
        }
        hideSegPeek();
        haptic(4);
        applySeg(idx);
      });
    });

    launchBtn.addEventListener('click', () => {
      hideSegPeek();
      haptic(8);
      const key = /** @type {'summary'|'biometrics'|'analyze'|'generate'} */ (
        launchBtn.dataset.segKey || 'summary'
      );
      opts.onAction?.(key);
    });

    applySeg(selectedSeg);
    b1Controls.append(segTrack, actionCard, peekToast);
    root.appendChild(b1Controls);
  }

  // ── KPI Tap AND Hold -> Formula Explainer ──
  for (const btn of [readyBtn, acwrBtn]) {
    let tmr = 0;
    let held = false;
    let sx = 0;
    let sy = 0;
    const cancel = () => {
      clearTimeout(tmr);
      tmr = 0;
    };
    btn.addEventListener('pointerdown', (e) => {
      held = false;
      sx = e.clientX;
      sy = e.clientY;
      tmr = window.setTimeout(() => {
        tmr = 0;
        held = true;
        selectedKpi = /** @type {'readiness'|'acwr'} */ (btn.dataset.kpi || 'readiness');
        explainerOpen = true;
        syncUi();
        haptic(8);
        renderExplainer();
        getCoreRigCtrl()?.triggerSniff?.(false, 0.26);
      }, HOLD_KPI_MS);
    });
    btn.addEventListener('pointermove', (e) => {
      if (tmr && Math.hypot(e.clientX - sx, e.clientY - sy) > MOVE_CANCEL_PX) cancel();
    });
    btn.addEventListener('pointerup', cancel);
    btn.addEventListener('pointercancel', () => {
      cancel();
      held = false;
    });
    btn.addEventListener('pointerleave', cancel);
    btn.addEventListener('click', () => {
      if (held) {
        held = false;
        return;
      }
      const target = /** @type {'readiness'|'acwr'} */ (btn.dataset.kpi || 'readiness');
      if (selectedKpi === target) {
        explainerOpen = !explainerOpen;
      } else {
        selectedKpi = target;
        explainerOpen = true;
      }
      syncUi();
      haptic(4);
      renderExplainer();
    });
  }

  expToggle.addEventListener('click', () => {
    explainerOpen = !explainerOpen;
    syncUi();
    haptic(4);
    renderExplainer();
  });

  renderExplainer();
  mount.replaceChildren(root);

  // ── Mount Single 2.5D WebGL Rig (140px Hero mirrored to 44px Compact Header Orb) ──
  pauseFabMascot(document.getElementById('claude-fab-container'));
  try {
    /** @type {any} */
    let ctrl = null;
    if (flag('panda-rive')) {
      try {
        const { attachPandaRive } = await import('./shared/panda-rive.js');
        ctrl = await attachPandaRive(orbSlot, { stageContainer: orbMedia, fallbackSize: 140, listenGlobalBus: false });
      } catch (err) {
        console.warn('[Core] Rive failed, back to rig:', err);
      }
    }
    const rigMod = ctrl ? null : await import('./shared/panda-rig.js');
    const assets = await rigMod?.loadRigAssets();
    // Guard against fast navigation off s-intel or re-mount during async asset load (<= 1 WebGL ctx).
    const intelEl = document.getElementById('s-intel');
    if (!isCoreMountCurrent(gen) || !orbMedia.isConnected || (intelEl && !intelEl.classList.contains('active'))) {
      ctrl?.destroy();
      return;
    }
    const compactCanvas = /** @type {HTMLCanvasElement|null} */ (
      document.getElementById('intel-compact-canvas')
    );
    ctrl?.setMirrorCanvas(compactCanvas);
    ctrl ??= rigMod?.attachPandaRig(orbSlot, assets, {
      stageContainer: orbMedia,
      mirrorCanvas: compactCanvas,
      fallbackSize: 140,
      listenGlobalBus: false,
    });

    // Mouse-only hover aversion & tap micro nose/whisker movement on 140px orb
    const uiGroup = listenerGroup(heroOrb);
    uiGroup.add('pointerenter', (e) => {
      if (/** @type {PointerEvent} */ (e).pointerType !== 'mouse') return;
      const r = heroOrb.getBoundingClientRect();
      const relX =
        r.width > 0
          ? (/** @type {PointerEvent} */ (e).clientX - (r.left + r.width / 2)) / (r.width / 2)
          : 0;
      const awaySide = relX <= 0 ? 1 : -1;
      heroOrb.classList.add('is-averting');
      ctrl.setHoverLook?.(awaySide, 0.22);
      ctrl.triggerSniff?.(false, 0.22);
    });
    uiGroup.add('pointerleave', (e) => {
      if (/** @type {PointerEvent} */ (e).pointerType !== 'mouse') return;
      heroOrb.classList.remove('is-averting');
      ctrl.clearHoverLook?.();
      ctrl.triggerBlink?.();
    });
    uiGroup.add('click', () => {
      heroOrb.classList.remove('is-averting');
      ctrl.clearHoverLook?.();
      ctrl.triggerSniff?.(false, 0.28);
      ctrl.triggerBreathPulse?.(0.24);
      haptic(4);
      window.setTimeout(() => {
        if (getCoreRigCtrl() === ctrl) ctrl.triggerBlink?.();
      }, 220);
    });

    if (!attachCoreRigController(gen, ctrl, uiGroup)) {
      return;
    }

    // T4 Quiet Focus Pull gentle wake: squint 0.24 -> 0 + blink + subtle micro nose/whisker twitch (0.26)
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!reduced) {
      ctrl.setHoverLook?.(0, 0.24);
      ctrl.triggerSniff?.(false, 0.26);
      window.setTimeout(() => {
        if (getCoreRigCtrl() !== ctrl) return;
        ctrl.clearHoverLook?.();
        ctrl.triggerBlink?.();
        ctrl.triggerBreathPulse?.(0.24);
      }, 150);
    }
  } catch {
    // Graceful static WebP fallback already present inside orbMedia
  }
}
