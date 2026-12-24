// @ts-check
/* ════════════════════════════════════════════════════════
   backup-lock.view.js — шторки «копия с паролем» (PRIV-3)
   Грузится лениво из profile.js. Пароль живёт только в полях шторки.
   ════════════════════════════════════════════════════════ */

import { tri } from './locale.store.js';
import { TextField } from './ui/factory.js';
import { attachSheet } from './shared/sheet.js';
import { lockBackup, unlockBackup, MIN_PASSWORD } from './shared/backup-crypto.js';

/** @param {string} tag @param {string} text @param {string} [style] */
function _el(tag, text, style = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.style.cssText = style;
  return node;
}

/**
 * Общий каркас. `run` возвращает текст ошибки или '' (лист закрывается).
 * @param {{ title: string, note?: string, warn?: string, submit: string,
 *   autocomplete: string, placeholders: string[],
 *   ready: (v: string[]) => boolean,
 *   run: (v: string[], alive: () => boolean) => Promise<string> }} o
 */
function _open(o) {
  const overlay = _el('div', '');
  overlay.className = 'modal-overlay backup-lock-overlay';
  // Паспорт данных (z-index 5000) зовёт экспорт поверх себя — лист выше него.
  overlay.style.zIndex = '9500';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', o.title);

  const form = /** @type {HTMLFormElement} */ (_el('form', '', 'display:flex;flex-direction:column;gap:var(--sp-1-5)'));
  form.className = 'modal-sheet';
  const handle = _el('div', '');
  handle.className = 'modal-handle';
  const title = _el('div', o.title);
  title.className = 'modal-title';
  form.append(handle, title);
  const small = 'margin:0;font-size:var(--fs-2);color:';
  if (o.note) form.append(_el('p', o.note, `${small}var(--c-text-2)`));

  const inputs = o.placeholders.map((placeholder) => {
    const field = TextField({ type: 'password', placeholder });
    field.inputEl.setAttribute('autocomplete', o.autocomplete);
    field.inputEl.setAttribute('aria-label', placeholder);
    form.append(field);
    return /** @type {HTMLInputElement} */ (field.inputEl);
  });
  if (o.warn) form.append(_el('p', o.warn, `${small}var(--c-amber)`));
  const error = _el('p', '', `${small}var(--c-red)`);
  error.setAttribute('role', 'alert');

  const submit = /** @type {HTMLButtonElement} */ (_el('button', o.submit, 'width:100%'));
  submit.type = 'submit';
  submit.className = 'btn btn-primary';
  const cancel = /** @type {HTMLButtonElement} */ (_el('button', tri('Отмена', 'Cancel', 'Ακύρωση'), 'width:100%'));
  cancel.type = 'button';
  cancel.className = 'btn btn-soft';
  form.append(error, submit, cancel);
  overlay.append(form);

  let alive = true;
  let busy = false;
  const values = () => inputs.map((i) => i.value);
  const sync = () => {
    submit.disabled = busy || !o.ready(values());
  };
  const sheet = attachSheet(overlay, { id: 'backup-lock', onClose: () => { alive = false; } });
  cancel.addEventListener('click', sheet.close);
  form.addEventListener('input', () => {
    error.textContent = '';
    sync();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy || !o.ready(values())) return;
    busy = true;
    sync();
    try {
      // PBKDF2 занимает заметное время: «назад» за это время отменяет действие.
      const message = await o.run(values(), () => alive);
      if (!message) sheet.close();
      else error.textContent = message;
    } catch (err) {
      console.warn('[backup-lock]', err);
    } finally {
      busy = false;
      sync();
    }
  });
  sync();
  inputs[0]?.focus();
}

/** @param {{ getJson: () => Promise<string>, save: (file: string) => Promise<void> }} io */
export function openLockSheet({ getJson, save }) {
  _open({
    title: tri('Пароль для копии', 'Backup password', 'Κωδικός αντιγράφου'),
    note: tri(
      'Файл хранишь ты. Сервер не участвует.',
      'You keep the file. No server is involved.',
      'Το αρχείο το κρατάς εσύ. Κανένας διακομιστής δεν συμμετέχει.'
    ),
    warn: tri(
      'Забытый пароль не восстановить: без него файл не откроет никто.',
      'A forgotten password cannot be recovered: without it nobody can open the file.',
      'Ο κωδικός δεν ανακτάται αν τον ξεχάσεις: χωρίς αυτόν κανείς δεν ανοίγει το αρχείο.'
    ),
    submit: tri('Сохранить файл', 'Save file', 'Αποθήκευση αρχείου'),
    autocomplete: 'new-password',
    placeholders: [
      tri('Пароль, от 8 знаков', 'Password, 8+ characters', 'Κωδικός, 8+ χαρακτήρες'),
      tri('Повтори пароль', 'Repeat password', 'Επανάλαβε τον κωδικό'),
    ],
    ready: ([a, b]) => a.length >= MIN_PASSWORD && b.length > 0,
    run: async ([a, b], alive) => {
      if (a !== b) return tri('Пароли не совпадают', 'Passwords do not match', 'Οι κωδικοί δεν ταιριάζουν');
      const file = await lockBackup(await getJson(), a);
      if (alive()) await save(file);
      return '';
    },
  });
}

/** @param {string} text зашифрованный файл @param {(json: string) => Promise<void>} apply */
export function openUnlockSheet(text, apply) {
  _open({
    title: tri('Файл защищён паролем', 'This file is password-protected', 'Το αρχείο προστατεύεται με κωδικό'),
    submit: tri('Открыть', 'Open', 'Άνοιγμα'),
    autocomplete: 'current-password',
    placeholders: [tri('Пароль для копии', 'Backup password', 'Κωδικός αντιγράφου')],
    ready: ([a]) => a.length > 0,
    run: async ([password], alive) => {
      let json;
      try {
        json = await unlockBackup(text, password);
      } catch {
        return tri(
          'Неверный пароль или файл повреждён',
          'Wrong password or damaged file',
          'Λάθος κωδικός ή κατεστραμμένο αρχείο'
        );
      }
      if (alive()) await apply(json);
      return '';
    },
  });
}
