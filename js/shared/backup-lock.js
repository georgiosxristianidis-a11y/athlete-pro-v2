// @ts-check
/* ════════════════════════════════════════════════════════
   shared/backup-lock.js — копия с паролем: крипта и две шторки (PRIV-3)
   PBKDF2-SHA256 → AES-GCM-256. Пароль нигде не хранится: забытый не
   восстановить. Файл остаётся `.json`, чтобы выбор файла на Android не менялся.
   ════════════════════════════════════════════════════════ */

export const LOCKED_FORMAT = 'athlete-pro-locked-backup';
export const MIN_PASSWORD = 8;
const LOCKED_VERSION = 1;
const ITERATIONS = 600_000;
/* Число итераций читается из файла: потолок не даёт чужому файлу повесить телефон. */
const MAX_ITERATIONS = 2_000_000;

/** @param {Uint8Array} bytes */
function toB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

/** @param {string} b64 */
function fromB64(b64) {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/** @param {string} password @param {Uint8Array<ArrayBuffer>} salt @param {number} iterations */
async function deriveKey(password, salt, iterations) {
  // NFC: один и тот же пароль с разных клавиатур даёт разные байты.
  const raw = new TextEncoder().encode(password.normalize('NFC'));
  const base = await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/** @param {string} text @returns {any} конверт или null (обычный JSON, мусор) */
function readEnvelope(text) {
  try {
    const env = JSON.parse(text);
    return env && env.format === LOCKED_FORMAT ? env : null;
  } catch {
    return null;
  }
}

/** @param {string} text */
export function isLockedBackup(text) {
  return readEnvelope(text) !== null;
}

/** @param {string} json бэкап открытым текстом @param {string} password @returns {Promise<string>} */
export async function lockBackup(json, password) {
  if (password.length < MIN_PASSWORD) throw new Error('Password too short');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITERATIONS);
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(json)
  );
  return JSON.stringify({
    format: LOCKED_FORMAT,
    v: LOCKED_VERSION,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: toB64(salt) },
    iv: toB64(iv),
    data: toB64(new Uint8Array(data)),
  });
}

/**
 * Неверный пароль и порча файла для AES-GCM неразличимы — ошибка одна.
 * @param {string} text @param {string} password @returns {Promise<string>}
 */
export async function unlockBackup(text, password) {
  const env = readEnvelope(text);
  const iterations = env?.kdf?.iterations;
  if (
    env?.v !== LOCKED_VERSION ||
    !Number.isInteger(iterations) ||
    iterations < 1 ||
    iterations > MAX_ITERATIONS
  ) {
    throw new Error('Unsupported locked backup');
  }
  try {
    const key = await deriveKey(password, fromB64(env.kdf.salt), iterations);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromB64(env.iv) },
      key,
      fromB64(env.data)
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new Error('Wrong password or damaged file');
  }
}

/* Шторки. Пароль живёт только в их полях. */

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
async function _open(o) {
  // Динамически: крипта выше остаётся чистой и импортируется в node без DOM.
  const [{ tri }, { TextField }, { attachSheet }] = await Promise.all([
    import('../locale.store.js'),
    import('../ui/factory.js'),
    import('./sheet.js'),
  ]);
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
    submit.style.opacity = submit.disabled ? '0.5' : '';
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
export async function openLockSheet({ getJson, save }) {
  const { tri } = await import('../locale.store.js');
  await _open({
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
export async function openUnlockSheet(text, apply) {
  const { tri } = await import('../locale.store.js');
  await _open({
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
