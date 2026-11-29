// Ядро проверки «ветка несёт бамп версии» (VER-1). Только вычисления, ни строки вывода.
//
// Выделено из `test/version-bump-required.test.js`, когда тот же вопрос понадобился
// ещё в двух местах: в pre-push (`scripts/check-version-bump.mjs`) и в предмёржевой
// сверке (`scripts/premerge-check.mjs`). Три копии формулы «равна или ниже = красный»
// разъехались бы на первой правке, и гард VER-1 зеленел бы там, где pre-push краснеет
// (или наоборот). Тот же приём, что у `drift-core.mjs`: один файл вычислений, много
// потребителей.
//
// Сети здесь нет. Что читать и откуда — решает вызывающий.

export const VERSION_FILE = 'js/version.js';

/** Код, который видит пользователь. Тесты, скрипты и доки бампа не требуют. */
export function isProduct(p) {
  if (p === VERSION_FILE) return false;
  return p.startsWith('js/') || p.startsWith('css/');
}

/** BOM у файла есть — якорим по export, как в version-sync.test.js. */
export function parseVersion(text) {
  return text?.match(/export const VERSION\s*=\s*'([^']+)'/)?.[1] ?? null;
}

/** -1 / 0 / 1; null — формат не x.y.z, судить о порядке нечем. */
export function compareVersions(a, b) {
  const norm = (v) => v.split('.').map((n) => Number(n));
  const av = norm(a);
  const bv = norm(b);
  if (av.length !== 3 || bv.length !== 3) return null;
  if (av.some(Number.isNaN) || bv.some(Number.isNaN)) return null;
  for (let i = 0; i < 3; i++) {
    if (av[i] !== bv[i]) return av[i] > bv[i] ? 1 : -1;
  }
  return 0;
}

/** Одна и та же подсказка в тесте, в pre-push и в премёрже. */
export const BUMP_HOW =
  `Лечение: поднять VERSION в ${VERSION_FILE}, следом package.json и package-lock.json ` +
  `(npm install), затем npm run build:sw. Обход, если правка не едет в прод: VERSION_BUMP_OK=1.`;

/**
 * Вердикт по версии ветки против базы.
 *
 * Красным (`fail`) бывают три вещи: версия ветки не читается, она равна базовой,
 * она ниже базовой. «Ниже» — обычно след ребейза поверх чужого релиза: мёрж откатит
 * номер назад. Проверка имеет смысл только когда ветка правит продуктовый код —
 * иначе версия в диффе не участвует и отставшая ветка выглядела бы «ниже» зря.
 *
 * @param {{mine: string|null, base: string|null, product: string[], baseRef: string}} input
 * @returns {{status: 'pass'|'fail'|'skip', message: string}}
 */
export function judgeVersion({ mine, base, product, baseRef }) {
  if (product.length === 0) {
    return {
      status: 'skip',
      message: 'продуктового кода (js/, css/) в ветке нет — бамп не требуется',
    };
  }
  if (!mine) {
    return { status: 'fail', message: `не удалось прочитать VERSION из ${VERSION_FILE}` };
  }
  if (!base) {
    return {
      status: 'skip',
      message: `${VERSION_FILE} не читается на ${baseRef} — сравнивать не с чем`,
    };
  }

  const sorted = [...product].sort();
  const shown =
    sorted.slice(0, 5).join(', ') + (sorted.length > 5 ? `, … (+${sorted.length - 5})` : '');

  const order = compareVersions(mine, base);
  if (mine === base || order === 0) {
    return {
      status: 'fail',
      message:
        `Ветка правит продуктовый код (${shown}), но версия та же, что в ${baseRef}: ${mine}. ` +
        `Прод и smoke:prod различают релизы по этому номеру. ${BUMP_HOW}`,
    };
  }
  if (order === -1) {
    return {
      status: 'fail',
      message:
        `Версия ветки ${mine} НИЖЕ, чем в ${baseRef} (${base}) — мёрж откатит номер назад. ` +
        `Обычно это след ребейза поверх чужого релиза. ${BUMP_HOW}`,
    };
  }
  return { status: 'pass', message: `версия ${mine} выше ${baseRef} (${base})` };
}
