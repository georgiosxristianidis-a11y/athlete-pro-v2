// @ts-check
/* ════════════════════════════════════════════════════════
   shared/backup-crypto.js — копия с паролем (чистый модуль, без DOM и IDB)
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
