// @ts-check
/* ════════════════════════════════════════════════════════
   shared/equipment-label.js — снаряд упражнения словами (HINT-1 шторка, HINT-2 имя)
   Чистый модуль: ни DOM, ни store. Словарь общий для шторки «Техника»
   (exercise-hint.js) и суффикса имени «Упражнение (снаряд)» (флаг exercise-eq-name).
   ════════════════════════════════════════════════════════ */

/** @type {Record<string, [string, string, string]>} снаряд библиотеки → ru/en/el */
export const EQ = {
  barbell: ['штанга', 'barbell', 'μπάρα'],
  dumbbell: ['гантели', 'dumbbells', 'αλτήρες'],
  cable: ['блок', 'cable', 'τροχαλία'],
  machine: ['тренажёр', 'machine', 'μηχάνημα'],
  bodyweight: ['свой вес', 'bodyweight', 'σωματικό βάρος'],
  'ez-bar': ['EZ-гриф', 'EZ bar', 'μπάρα EZ'],
  'smith machine': ['машина Смита', 'Smith machine', 'μηχάνημα Smith'],
  kettlebell: ['гиря', 'kettlebell', 'kettlebell'],
  band: ['резина', 'band', 'λάστιχο'],
};

/**
 * Основы слов снаряда на всех языках: есть в имени — суффикс снаряда не нужен.
 * `bodyweight` суффикса не получает вовсе: «Подтягивания (свой вес)» — шум, не различитель.
 * @type {Record<string, RegExp>}
 */
const EQ_IN_NAME = {
  barbell: /barbell|штанг|μπάρα/i,
  dumbbell: /dumbbell|\bdb\b|гантел|αλτήρ/i,
  cable: /cable|блок|τροχαλ/i,
  machine: /machine|тренаж|μηχάνημα|smith|смит/i,
  'ez-bar': /\bez\b|ez-|ez-гриф/i,
  'smith machine': /smith|смит/i,
  kettlebell: /kettlebell|гир[яиюе]/i,
  band: /\bband|резин|λάστιχ/i,
};

/** Способ выполнения: [признак в имени карточки, признак в подписи, ru/en/el]. */
const WAYS = /** @type {Array<[RegExp, RegExp, [string, string, string]]>} */ ([
  [/\balternat/i, /alternat|поочерёд|поочеред|εναλλ/i, ['поочерёдно', 'alternating', 'εναλλάξ']],
  [/\b(single|one)[- ]arm\b/i, /(single|one)[- ]arm|одной рук|με ένα χέρι/i, ['одной рукой', 'single-arm', 'με ένα χέρι']],
]);

const LANG_IX = /** @type {const} */ ({ ru: 0, en: 1, el: 2 });

/**
 * Снаряд словами на языке UI; неизвестный ключ — сам ключ.
 * @param {string} eq @param {string} lang
 */
export function eqWord(eq, lang) {
  const row = EQ[eq];
  return row ? row[LANG_IX[/** @type {'ru'|'en'|'el'} */ (lang)] ?? 1] : eq;
}

/**
 * HINT-2: «Упражнение (снаряд[, способ])» — различитель близнецов, как у трекеров.
 * Только отображение: хранимое `ex.name` не трогается. Снаряд/способ, уже видные
 * в подписи, второй раз не добавляются; нечего добавить — подпись как есть.
 * @param {string} label — подпись на языке UI (ru — из библиотеки, en/el — имя карточки)
 * @param {string} name  — каноническое имя карточки (признак способа)
 * @param {string} eq    — ключ снаряда библиотеки ('' — неизвестен)
 * @param {string} lang
 * @returns {string}
 */
export function withEquipment(label, name, eq, lang) {
  const text = String(label || '');
  const parts = [];
  const re = EQ_IN_NAME[eq];
  if (re && EQ[eq] && !re.test(text)) {
    const w = eqWord(eq, lang);
    parts.push(lang === 'en' ? w.charAt(0).toUpperCase() + w.slice(1) : w);
  }
  for (const [inName, inLabel, words] of WAYS) {
    if (inName.test(String(name || '')) && !inLabel.test(text)) {
      parts.push(words[LANG_IX[/** @type {'ru'|'en'|'el'} */ (lang)] ?? 1]);
    }
  }
  if (!parts.length) return text;
  // «Становая тяга (классика)» → «Становая тяга (классика, штанга)», не две скобки подряд.
  return text.endsWith(')') ? `${text.slice(0, -1)}, ${parts.join(', ')})` : `${text} (${parts.join(', ')})`;
}
