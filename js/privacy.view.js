// @ts-check
/* ════════════════════════════════════════════════════════
   privacy.view.js — Privacy UI
   ────────────────────────────────────────────────────────
   • renderPrivacyCard()   — tri-state segmented + AI toggle + entry to passport/audit
   • openDataPassport()    — modal: per-store record counts + export/delete
   • openAuditLog()        — modal: last 50 fetch events
   ════════════════════════════════════════════════════════ */

import {
  getPrivacyMode,
  getAiEnabled,
  setPrivacyMode,
  revokeAiConsent,
  getAuditLog,
  clearAuditLog,
  loadPassportData,
  eraseAllUserData,
} from './privacy.store.js';
import { isUsageEnabled, setUsageEnabled, getUsageState } from './usage.js';
import { t, getLang, tri } from './locale.store.js';
import { esc, haptic, dismissOverlay } from './shared/utils.js';
import { confirmDialog } from './shared/confirm.js';
import { attachSheet, closeSheet } from './shared/sheet.js';
import { requestAiConsent } from './ai-consent.view.js';
import { on } from './events.js';
import { initSegPill } from './ui/seg-pill.js';

on('privacy:setMode', (el) => _setMode(el.dataset.mode));
on('privacy:toggleAi', () => _toggleAi());
on('privacy:passport', () => openDataPassport());
on('privacy:audit', () => openAuditLog());
on('privacy:closeOverlay', (el) => _closeOverlay(el.dataset.overlay));
on('privacy:exportAndClose', () => {
  window.Profile?.exportData();
  _closeOverlay('data-passport-overlay');
});
on('privacy:confirmDelete', () => _confirmDelete());
on('privacy:clearAudit', () => _clearAudit());
on('privacy:toggleUsage', () => _toggleUsage());

const MODES = [
  { id: 'cloud', label: 'Cloud', desc: 'AI Coach + cloud sync available.' },
  {
    id: 'anon',
    label: 'Anonymous',
    get desc() {
      return tri(
        'ИИ получает цель, стаж, оборудование, возраст диапазоном и тренировки без дат. Фото не уходят.',
        'AI gets your goal, experience, equipment, age range and workouts without dates. No photos.',
        'Το AI λαμβάνει στόχο, εμπειρία, εξοπλισμό, εύρος ηλικίας και προπονήσεις χωρίς ημερομηνίες. Χωρίς φωτογραφίες.',
      );
    },
  },
  { id: 'airgap', label: 'Air-Gapped', desc: 'Zero data leaves this device. AI is disabled.' },
];

/* ════════════════════════════════════════════════════════
   PRIVACY CARD — drop this into Profile screen
   ════════════════════════════════════════════════════════ */

export function renderPrivacyCard() {
  const mode = getPrivacyMode();
  const ai = getAiEnabled();
  const cur = MODES.find((m) => m.id === mode) || MODES[2];

  return `
    <div class="section-header" style="margin-top:var(--sp-3)">
      <span class="section-label">${t('privacy.title')}</span>
      <span class="privacy-mode-tag privacy-mode-${mode}">
        ${_modeIcon(mode)}<span>${t(`privacy.${mode}`)}</span>
      </span>
    </div>

    <div class="profile-card privacy-card">
      <div class="privacy-segment" role="tablist" aria-label="Privacy mode">
        ${MODES.map(
          (m) => `
          <button class="privacy-seg-btn ${m.id === mode ? 'active' : ''}"
                  data-mode="${m.id}" role="tab" aria-selected="${m.id === mode}"
                  data-action="privacy:setMode">
            ${_modeIcon(m.id)}
            <span>${t(`privacy.${m.id}`)}</span>
          </button>`
        ).join('')}
      </div>

      <div class="privacy-desc" id="privacy-desc">${cur.desc}</div>

      
      <div class="pref-row">
        <div class="pref-info">
          <div class="pref-title">${t('privacy.ai_coach')}</div>
          <div class="pref-sub">
            ${mode === 'airgap' ? t('privacy.ai_desc_airgap') : t('privacy.ai_desc_active')}
          </div>
        </div>
        <div class="switch-wrap ${mode === 'airgap' ? 'switch-disabled' : ''}"
             ${mode === 'airgap' ? '' : 'data-action="privacy:toggleAi"'}>
          <div class="switch ${ai && mode !== 'airgap' ? 'on' : ''}" id="sw-privacy-ai">
            <div class="switch-thumb"></div>
          </div>
        </div>
      </div>

      ${_renderUsageRow(mode)}

      <button class="data-btn" data-action="privacy:passport">
        <div class="data-btn-icon" style="background:var(--c-secondary-bg)">
          ${_iconPassport()}
        </div>
        <div class="data-btn-info">
          <div class="data-btn-title">${t('privacy.passport')}</div>
          <div class="data-btn-sub">${t('privacy.passport_sub')}</div>
        </div>
        ${_iconChevron()}
      </button>

      
      <button class="data-btn" data-action="privacy:audit">
        <div class="data-btn-icon" style="background:var(--c-blue-bg)">
          ${_iconAudit()}
        </div>
        <div class="data-btn-info">
          <div class="data-btn-title">${t('privacy.audit')}</div>
          <div class="data-btn-sub">${t('privacy.audit_sub')}</div>
        </div>
        ${_iconChevron()}
      </button>

      ${_renderLegalLinks()}
    </div>
  `;
}

/* ── Ссылки на статику legal/ — вне шелла, иначе уход из PWA рвёт сессию. ── */
function _renderLegalLinks() {
  const lang = getLang() === 'ru' ? 'ru' : 'en';
  const docs = [
    { id: 'privacy', key: 'privacy.legal_privacy' },
    { id: 'terms', key: 'privacy.legal_terms' },
    { id: 'consent', key: 'privacy.legal_consent' },
  ];
  return `
      <nav class="privacy-legal" aria-label="${t('privacy.title')}">
        ${docs.map((d) => `<a href="/legal/${d.id}.${lang}.html" target="_blank" rel="noopener">${t(d.key)}</a>`).join('')}
      </nav>
`;
}

/* ── Строка счётчика установок (js/usage.js) ──
   Флаг 'usage-stats' OFF → строки нет вовсе. ON → строка есть всегда, даже
   когда счётчик заперт снаружи (DNT, самоисключение): молчаливый тумблер
   без объяснения — ровно тот тип UI, который заставляет искать подвох.
   В режиме airgap строка честно говорит, что уходит только агрегат. */
function _renderUsageRow(mode) {
  const state = getUsageState();
  if (state === 'flag') return '';

  const locked = state === 'dnt' || state === 'excluded';
  const on = !locked && isUsageEnabled();
  const sub = locked
    ? t(`privacy.usage_${state}`)
    : mode === 'airgap'
      ? t('privacy.usage_desc_airgap')
      : t('privacy.usage_desc');

  return `
      <div class="pref-row">
        <div class="pref-info">
          <div class="pref-title">${t('privacy.usage')}</div>
          <div class="pref-sub">${sub}</div>
        </div>
        <div class="switch-wrap ${locked ? 'switch-disabled' : ''}"
             ${locked ? '' : 'data-action="privacy:toggleUsage"'}>
          <div class="switch ${on ? 'on' : ''}" id="sw-privacy-usage">
            <div class="switch-thumb"></div>
          </div>
        </div>
      </div>
`;
}

/* ════════════════════════════════════════════════════════
   ACTIONS
   ════════════════════════════════════════════════════════ */

async function _setMode(mode) {
  await setPrivacyMode(mode);
  // Re-render the privacy card in place (section-header + profile-card pair)
  const cardEl = document.querySelector('.privacy-card');
  const sectionHeader = cardEl?.previousElementSibling;
  if (cardEl && sectionHeader?.classList.contains('section-header')) {
    const wrap = document.createElement('template');
    wrap.innerHTML = renderPrivacyCard().trim();
    const newNodes = Array.from(wrap.content.children);
    if (newNodes.length >= 2) {
      // Хост пилюли переживает рендер: иначе глайд едет от нуля (design.md § Motion, п. 6).
      const liveSeg = cardEl.querySelector('.privacy-segment');
      const newSeg = newNodes[1].querySelector('.privacy-segment');
      if (liveSeg && newSeg) {
        liveSeg.querySelectorAll('.privacy-seg-btn').forEach((b) => {
          const on = b.dataset.mode === mode;
          b.classList.toggle('active', on);
          b.setAttribute('aria-selected', String(on));
        });
        newSeg.replaceWith(liveSeg);
        initSegPill(liveSeg);
      }
      cardEl.replaceWith(newNodes[1]);
      sectionHeader.replaceWith(newNodes[0]);
    }
  } else if (window.Profile?.load) {
    window.Profile.load();
  }
  _flashStatusBar();
  haptic(10);
}

async function _toggleAi() {
  const cur = getAiEnabled();
  // P0-AI-CONSENT (решения 6-7): включение — только через экран согласия;
  // выключение стирает маркер (revokeAiConsent), следующее — снова через экран.
  let next = false;
  if (cur) await revokeAiConsent();
  else next = await requestAiConsent();
  const sw = document.getElementById('sw-privacy-ai');
  if (sw) sw.classList.toggle('on', next);
  if (cur) haptic(8);
}

async function _toggleUsage() {
  const cur = isUsageEnabled();
  await setUsageEnabled(!cur);
  const sw = document.getElementById('sw-privacy-usage');
  if (sw) sw.classList.toggle('on', !cur);
  haptic(8);
}

/* ════════════════════════════════════════════════════════
   DATA PASSPORT
   ════════════════════════════════════════════════════════ */

export async function openDataPassport() {
  const { workouts, orms, metrics, settings, events } = await loadPassportData();

  const audit = getAuditLog();
  const sentRecently = audit.filter((a) => a.allowed && Date.now() - a.t < 30 * 24 * 3600e3);
  const aiCalls = sentRecently.filter((a) => a.kind === 'ai').length;
  const syncCalls = sentRecently.filter((a) => a.kind === 'sync').length;

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay sd-overlay';
  overlay.id = 'data-passport-overlay';
  overlay.style.zIndex = '5000';
  overlay.innerHTML = `
    <div class="modal-sheet" style="max-height:88vh;overflow-y:auto">
      <div class="modal-handle"></div>
      <div class="modal-header">
        <div class="modal-title">${t('privacy.passport')}</div>
        <button class="btn-icon-sm" data-action="privacy:closeOverlay" data-overlay="data-passport-overlay" aria-label="Close">
          ${_iconClose()}
        </button>
      </div>

      <div class="passport-section-label">${t('privacy.device')}</div>
      <div class="passport-grid">
        ${_passportTile(workouts.length, 'Workouts')}
        ${_passportTile(orms.length, 'PR records')}
        ${_passportTile(metrics.length, 'Body metrics')}
        ${_passportTile(events.length, 'Events')}
        ${_passportTile(Object.keys(settings || {}).length, 'Settings')}
      </div>

      <div class="passport-section-label">${t('privacy.sent')}</div>
      <div class="passport-grid">
        ${_passportTile(aiCalls, 'AI requests', aiCalls === 0)}
        ${_passportTile(syncCalls, 'Sync events', syncCalls === 0)}
      </div>

      <div class="passport-section-label">${t('privacy.storage')}</div>
      <div class="passport-row">
        <span class="passport-row-key">IndexedDB</span>
        <span class="passport-row-val">${t('privacy.indexeddb')}</span>
      </div>
      <div class="passport-row">
        <span class="passport-row-key">localStorage</span>
        <span class="passport-row-val">${t('privacy.localstorage')}</span>
      </div>
      <div class="passport-row">
        <span class="passport-row-key">Cloud / server</span>
        <span class="passport-row-val">${getPrivacyMode() === 'airgap' ? t('privacy.desc.airgap') : t('privacy.cloud_server')}</span>
      </div>

      <div style="display:flex;flex-direction:column;gap:var(--sp-1);margin-top:var(--sp-3)">
        <button class="btn btn-primary" data-action="privacy:exportAndClose">
          ${t('privacy.export_all')}
        </button>
        <button class="btn btn-ghost" style="color:var(--c-red);border-color:rgba(232,132,140,0.3)"
                data-action="privacy:confirmDelete">
          ${t('privacy.delete_all')}
        </button>
      </div>
    </div>`;
  attachSheet(overlay, {
    id: 'data-passport',
    gestures: false,
    dismiss: () => dismissOverlay(overlay),
  });
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) _closeOverlay('data-passport-overlay');
  });
}

function _passportTile(num, label, dim = false) {
  return `<div class="passport-tile ${dim ? 'dim' : ''}">
    <span class="passport-num">${num}</span>
    <span class="passport-lbl">${label}</span>
  </div>`;
}

/* ════════════════════════════════════════════════════════
   AUDIT LOG
   ════════════════════════════════════════════════════════ */

export function openAuditLog() {
  const audit = getAuditLog();

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay sd-overlay';
  overlay.id = 'audit-overlay';
  overlay.style.zIndex = '5000';

  overlay.innerHTML = `
    <div class="modal-sheet" style="max-height:88vh;overflow-y:auto">
      <div class="modal-handle"></div>
      <div class="modal-header">
        <div class="modal-title">${t('privacy.audit')}</div>
        <button class="btn-icon-sm" data-action="privacy:closeOverlay" data-overlay="audit-overlay" aria-label="Close">
          ${_iconClose()}
        </button>
      </div>
      <div class="audit-summary">${_auditSummary(audit)}</div>
      <div class="audit-list">${_auditRows(audit)}</div>
      <button class="btn btn-ghost" style="margin-top:var(--sp-2)"
              data-action="privacy:clearAudit">
        ${t('privacy.clear_log')}
      </button>
    </div>`;
  attachSheet(overlay, {
    id: 'audit-log',
    gestures: false,
    dismiss: () => dismissOverlay(overlay),
  });
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) _closeOverlay('audit-overlay');
  });
}

function _auditSummary(audit) {
  const sent = audit.filter((a) => a.allowed).length;
  return t('privacy.audit_summary', { total: audit.length, sent, blocked: audit.length - sent });
}

function _auditRows(audit) {
  return audit.length === 0
    ? `<div class="audit-empty">${t('privacy.audit_empty')}</div>`
    : audit
        .map(
          (a) => `
        <div class="audit-row ${a.allowed ? 'allowed' : 'blocked'}">
          <div class="audit-row-left">
            <span class="audit-dot ${a.allowed ? '' : 'blocked'}"></span>
            <div>
              <div class="audit-url">${esc(a.url)}</div>
              <div class="audit-meta">${esc(a.kind)} · ${_relTime(a.t)}</div>
            </div>
          </div>
          <span class="audit-status">${a.allowed ? esc(t('privacy.status_sent')) : esc(a.reason || t('privacy.status_blocked'))}</span>
        </div>`
        )
        .join('');
}

// Журнал чистится на месте: закрыть и открыть заново — лишние выход и въезд
// листа, а закрывающийся узел с тем же id ещё жив до конца анимации.
async function _clearAudit() {
  await clearAuditLog();
  const o = _openOverlay('audit-overlay');
  if (!o) return;
  const audit = getAuditLog();
  o.querySelector('.audit-summary').innerHTML = _auditSummary(audit);
  o.querySelector('.audit-list').innerHTML = _auditRows(audit);
}

// Закрывающийся лист живёт до конца выхода (dismissOverlay): при быстром
// повторном открытии в DOM два узла с одним id, getElementById отдал бы уходящий.
const _openOverlay = (id) => document.querySelector(`#${id}:not([data-closing])`);

function _closeOverlay(id) {
  closeSheet(_openOverlay(id));
}

async function _confirmDelete() {
  const ok = await confirmDialog({
    title: tri('Удалить данные?', 'Delete data?', 'Διαγραφή δεδομένων;'),
    message: t('privacy.delete_confirm'),
    confirmLabel: tri('Удалить', 'Delete', 'Διαγραφή'),
    cancelLabel: tri('Отмена', 'Cancel', 'Ακύρωση'),
    danger: true,
  });
  if (!ok) return;
  await eraseAllUserData();
  location.reload();
}

/* ════════════════════════════════════════════════════════
   STATUS BAR FLASH — visual confirmation of mode change
   ════════════════════════════════════════════════════════ */
function _flashStatusBar() {
  const ind = document.getElementById('privacy-indicator');
  if (!ind) return;
  ind.classList.remove('flash');
  void ind.offsetWidth;
  ind.classList.add('flash');
}

/* ════════════════════════════════════════════════════════
   ICONS
   ════════════════════════════════════════════════════════ */

function _modeIcon(mode) {
  const paths = {
    cloud: '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>',
    anon: '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-1a7 7 0 0 1 14 0v1"/><line x1="3" y1="3" x2="21" y2="21"/>',
    airgap: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"
    width="14" height="14" style="flex-shrink:0">${paths[mode]}</svg>`;
}

function _iconPassport() {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="var(--c-secondary)"
    stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" width="18" height="18">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
    <polyline points="14 2 14 8 20 8"/>
    <circle cx="12" cy="14" r="3"/>
  </svg>`;
}

function _iconAudit() {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="var(--c-blue)"
    stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" width="18" height="18">
    <line x1="3" y1="12" x2="21" y2="12"/>
    <polyline points="3 6 12 6 21 6"/>
    <polyline points="3 18 8 18 21 18"/>
  </svg>`;
}

function _iconChevron() {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="var(--c-text-3)"
    stroke-width="1.5" stroke-linecap="round" width="16" height="16">
    <polyline points="9 18 15 12 9 6"/>
  </svg>`;
}

function _iconClose() {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.5" stroke-linecap="round" width="18" height="18">
    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
  </svg>`;
}

function _relTime(ts) {
  const d = Date.now() - ts;
  if (d < 60_000) return t('privacy.time_now');
  if (d < 3600_000) return t('privacy.time_m', { n: Math.floor(d / 60_000) });
  if (d < 86_400_000) return t('privacy.time_h', { n: Math.floor(d / 3600_000) });
  return t('privacy.time_d', { n: Math.floor(d / 86_400_000) });
}

/* ════════════════════════════════════════════════════════
   PUBLIC API — только импортом. Глобала window.Privacy нет: он стоял
   в app.js и держал privacy.view на бут-графе, а читателей у него
   не было ни одного (BOOT-TRIM, 2026-09-12).
   ════════════════════════════════════════════════════════ */
export const Privacy = {
  renderPrivacyCard,
  openDataPassport,
  openAuditLog,
  _setMode,
  _toggleAi,
  _closeOverlay,
  _confirmDelete,
  _clearAudit,
};
