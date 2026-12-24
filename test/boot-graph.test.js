// @ts-check
/**
 * BOOT-TRIM — Athlete Room, Integrity, panda, privacy.view, rest-timer and
 * pip stay off the first-frame graph.
 *
 * import-guard.test.js only checks that each modulepreload href exists on disk.
 * This file checks the inverse: the trimmed modules are not static imports of
 * the boot entry and are not advertised as modulepreload.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function readText(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/** Strip /* block *\/ and // line comments so JSDoc type-imports never match. */
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** Specifiers of ESM static import (not import()). */
function staticSpecs(src) {
  const code = stripComments(src);
  const specs = [];
  const re = /^[ \t]*import(?:\s+(?:type\s+)?(?:[\w${}*,\s]+)\s+from\s+|\s+)['"]([^'"]+)['"]/gm;
  let m;
  while ((m = re.exec(code))) specs.push(m[1]);
  return specs;
}

function modulepreloadHrefs(html) {
  const re = /<link\b[^>]*\brel=["']modulepreload["'][^>]*\bhref=["']([^"']+)["']/g;
  const hrefs = [];
  let m;
  while ((m = re.exec(html))) hrefs.push(m[1]);
  return hrefs;
}

const OFF_BOOT = {
  app: ['athlete-room', 'integrity', 'panda-video', 'panda-mood', 'privacy.view', 'dynamic-island'],
  pandaHosts: ['panda-video', 'panda-mood'],
  island: ['rest-timer', 'pip'],
  // strength-engine.js и profile.store.js сюда не входят намеренно: они
  // приезжают статическим импортом claude.store.js ← dashboard.js, то есть
  // сидят в первом кадре независимо от Athlete Room. Прелоад им положен —
  // см. 'the first-frame closure rides the install phase'.
  preload: [
    'js/shared/athlete-room.js',
    'js/shared/integrity.js',
    'js/shared/panda-video.js',
    'js/shared/panda-mood.js',
    'js/shared/lift-map.js',
    'js/profile.view/lift-bars.js',
    'js/privacy.view.js',
    'js/rest-timer.js',
    'js/features/pip.js',
    'js/shared/confirm.js',
    'js/ui/factory.js',
    'js/usage.js',
    // A14-хвост: остров и модули, которые до него доходят только через него.
    'js/shared/dynamic-island.js',
    'js/shared/island-tracker.js',
    'js/shared/sync-dot.js',
    'js/shared/exercise-shorthand.js',
    'js/island-profile.store.js',
  ],
  keepPreload: [
    'js/shared/cryptoClient.js',
    'js/shared/chamber-pill.js',
    'js/shared/block-names.js',
    'js/db/core.js',
    'js/shared/sparkline.js',
    'js/claude.store.js',
    'js/shared/spring.js',
    'js/flags.js',
    'js/shared/format.js',
    'js/shared/ppl-gauge.js',
  ],
};

describe('BOOT-TRIM: static imports off the critical path', () => {
  test('app.js has no static import of athlete-room / integrity / panda-* / privacy.view / dynamic-island', () => {
    const specs = staticSpecs(readText('js/app.js'));
    for (const needle of OFF_BOOT.app) {
      assert.ok(
        !specs.some((s) => s.includes(needle)),
        `app.js still statically imports a module matching '${needle}': ${specs.filter((s) => s.includes(needle)).join(', ')}`
      );
    }
  });

  test('dashboard.js has no static import of panda-*', () => {
    const specs = staticSpecs(readText('js/dashboard.js'));
    for (const needle of OFF_BOOT.pandaHosts) {
      assert.ok(
        !specs.some((s) => s.includes(needle)),
        `dashboard.js still statically imports a module matching '${needle}'`
      );
    }
  });

  test('boot modules have no static import of muscle-lumen', () => {
    for (const file of ['js/app.js', 'js/dashboard.js', 'js/workout.view/render.js']) {
      const specs = staticSpecs(readText(file));
      assert.ok(
        !specs.some((s) => s.includes('muscle-lumen')),
        `${file} statically imports muscle-lumen (must stay lazy import())`
      );
    }
  });

  test('dynamic-island.js has no static import of rest-timer / pip', () => {
    const specs = staticSpecs(readText('js/shared/dynamic-island.js'));
    for (const needle of OFF_BOOT.island) {
      assert.ok(
        !specs.some((s) => s.includes(needle)),
        `dynamic-island.js still statically imports a module matching '${needle}'`
      );
    }
  });

  /**
   * Снятие статического импорта увело связь из-под парсера в рантайм:
   * `window.RestTimer?.addTime()` на непоставленном глобале молча ничего не
   * делает, и тест выше остаётся зелёным. Единственный, кто этот глобал
   * ставит, — ленивый загрузчик `_loadWorkout()` в app.js. Уедет присваивание —
   * кнопки отдыха на острове перестанут отвечать без единой ошибки в консоли.
   */
  test('кнопки острова через window.RestTimer держатся на присваивании в _loadWorkout', () => {
    // Без вырезания комментариев гард зеленеет на закомментированной строке —
    // проверено вручную: `// window.RestTimer = RestTimer;` проходил насквозь.
    const code = (p) =>
      readText(p)
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/.*$/gm, '$1');

    const island = code('js/shared/dynamic-island.js');
    const app = code('js/app.js');

    assert.match(
      island,
      /window\.RestTimer\?\./,
      'остров зовёт RestTimer не через глобал — гард ниже проверяет не то'
    );

    const loader = app.match(/async function _loadWorkout\(\)[\s\S]*?\n\}/)?.[0];
    assert.ok(loader, 'не нашёл _loadWorkout() в app.js — гард потерял якорь');
    assert.match(
      loader,
      /^\s*window\.RestTimer\s*=\s*RestTimer/m,
      'глобал window.RestTimer больше не ставится: тап по +15 с и по пропуску отдыха умрёт молча'
    );

    // REST-HOME: присваивание было на месте, но Главная грузила модуль мимо
    // загрузчика. Живой путь держит e2e island-session-end, здесь — вход один.
    assert.match(loader, /if \(window\.Workout && window\.RestTimer\) return/);
    const bypass = /import\(\s*['"][^'"]*workout\.view\.js['"]\s*\)/;
    assert.match(loader, bypass, 'шаблон импорта не узнаёт сам загрузчик — проверка ниже пуста');
    const jsFiles = fs.readdirSync(path.join(ROOT, 'js'), { recursive: true }).map(String);
    const offenders = jsFiles
      .filter((f) => f.endsWith('.js') && f !== 'app.js')
      .filter((f) => bypass.test(code(`js/${f}`)));
    assert.deepEqual(offenders, [], 'workout.view.js грузить только через window._loadWorkout()');
  });

  test('rest-timer.js has no static import of panda-*', () => {
    const specs = staticSpecs(readText('js/rest-timer.js'));
    for (const needle of OFF_BOOT.pandaHosts) {
      assert.ok(
        !specs.some((s) => s.includes(needle)),
        `rest-timer.js still statically imports a module matching '${needle}'`
      );
    }
  });

  test('mascot-host.js has no static import of panda-*', () => {
    const specs = staticSpecs(readText('js/shared/mascot-host.js'));
    for (const needle of [...OFF_BOOT.pandaHosts, 'panda-atlas']) {
      assert.ok(
        !specs.some((s) => s.includes(needle)),
        `mascot-host.js still statically imports a module matching '${needle}'`
      );
    }
  });

  test('app.js and dashboard.js have no static import of panda-atlas', () => {
    for (const file of ['js/app.js', 'js/dashboard.js']) {
      const specs = staticSpecs(readText(file));
      assert.ok(
        !specs.some((s) => s.includes('panda-atlas')),
        `${file} statically imports panda-atlas (must stay lazy import())`
      );
    }
  });
});

describe('BOOT-TRIM: modulepreload is the boot closure only', () => {
  const hrefs = modulepreloadHrefs(readText('index.html'));

  test('sanity: index.html still declares the remaining boot preloads', () => {
    assert.ok(hrefs.length > 0, 'ожидались <link rel="modulepreload">');
    for (const keep of OFF_BOOT.keepPreload) {
      assert.ok(hrefs.includes(keep), `modulepreload lost boot module '${keep}'`);
    }
  });

  test('trimmed modules are not modulepreload-ed', () => {
    for (const href of OFF_BOOT.preload) {
      assert.ok(!hrefs.includes(href), `index.html still modulepreloads '${href}'`);
    }
  });
});

/**
 * Обратная сторона трима: прелоад-подсказки не просто хинт, по ним
 * scripts/build-sw.mjs собирает install-фазу прекеша. Модуль, который остался
 * статическим импортом первого кадра, но выпал из ASSETS в ASSETS_WARM, ломает
 * холодный офлайн-старт сразу после апдейта — warm-фаза туда ещё не доехала.
 */
describe('BOOT-TRIM: the first-frame closure rides the install phase', () => {
  /** Транзитивное замыкание статических import от entry-скриптов index.html. */
  function firstFrameClosure() {
    const html = readText('index.html');
    const entries = [
      ...html.matchAll(/<script[^>]*type=["']module["'][^>]*src=["']([^"']+)["']/g),
    ].map((m) => m[1]);
    const seen = new Set();
    const walk = (rel) => {
      const file = rel.replace(/^\//, '');
      if (seen.has(file) || !fs.existsSync(path.join(ROOT, file))) return;
      seen.add(file);
      for (const spec of staticSpecs(readText(file))) {
        if (!spec.startsWith('.')) continue;
        walk(path.posix.normalize(path.posix.join(path.posix.dirname(file), spec)));
      }
    };
    entries.forEach(walk);
    return seen;
  }

  /** Массив путей из манифеста sw.js по имени константы. */
  function swManifest(name) {
    const sw = readText('sw.js');
    const block = sw.match(new RegExp('const ' + name + ' = \\[([\\s\\S]*?)\\];'));
    assert.ok(block, `sw.js has no ${name} array`);
    return new Set([...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]));
  }

  test('every static import of boot is in ASSETS, not in ASSETS_WARM', () => {
    const boot = swManifest('ASSETS');
    const warm = swManifest('ASSETS_WARM');
    const stranded = [...firstFrameClosure()]
      .map((f) => '/' + f)
      .filter((f) => !boot.has(f))
      .sort();
    assert.deepEqual(
      stranded,
      [],
      'модули первого кадра уехали мимо install-фазы ' +
        `(${stranded.map((f) => (warm.has(f) ? f + ' [warm]' : f + ' [не кэшируется]')).join(', ')}) — ` +
        'верни им <link rel="modulepreload"> или сними статический импорт с бут-графа'
    );
  });
});

describe('BOOT-TRIM: empty Home paints before the panda chunk', () => {
  const dash = stripComments(readText('js/dashboard.js'));

  test('_buildEmptyState stays synchronous', () => {
    assert.equal(
      /async\s+function\s+_buildEmptyState/.test(dash),
      false,
      'разметка пустого Home снова ждёт импорт: _buildEmptyState стал async'
    );
    assert.match(dash, /screen\.innerHTML\s*=\s*_buildEmptyState\(/);
    assert.equal(
      /screen\.innerHTML\s*=\s*await\s+_buildEmptyState\(/.test(dash),
      false,
      'load() снова await-ит разметку пустого Home'
    );
  });

  test('mascot hydration degrades instead of rejecting load()', () => {
    assert.match(dash, /async\s+function\s+_hydrateMascot/);
    // Тело берём окном по LF-нормализованному тексту: слайс по '\n  }\n'
    // зеленел бы в CI и краснел на CRLF-чекауте.
    const lf = dash.replace(/\r\n/g, '\n');
    const body = lf.slice(lf.indexOf('async function _hydrateMascot'));
    assert.match(
      body.slice(0, body.indexOf('\n  }\n') + 5),
      /catch/,
      '_hydrateMascot без catch: провал чанка панды роняет Home'
    );
  });
});

describe('BOOT-TRIM: empty Home video does not preload=auto', () => {
  test('dashboard.js, claude.view.js and mascot-host.js use preload=metadata, not auto', () => {
    const dash = stripComments(readText('js/dashboard.js'));
    const claude = stripComments(readText('js/claude.view.js'));
    const host = stripComments(readText('js/shared/mascot-host.js'));
    assert.equal(dash.includes('preload="auto"'), false, 'dashboard.js still has preload="auto"');
    assert.equal(
      claude.includes('preload="auto"'),
      false,
      'claude.view.js still has preload="auto"'
    );
    assert.equal(
      /preload\s*=\s*['"]auto['"]|setAttribute\(['"]preload['"],\s*['"]auto['"]\)/.test(host),
      false,
      'mascot-host.js still uses preload=auto'
    );
    assert.match(dash, /preload="metadata"/);
    assert.match(host, /setAttribute\(['"]preload['"],\s*['"]metadata['"]\)/);
  });

  test('panda-atlas.js: preload=auto нигде, дефолт опции — metadata', () => {
    // Атлас пишет preload из переменной, поэтому литерального запрета мало:
    // гард держит и дефолт `options.preload || 'metadata'`.
    const atlas = stripComments(readText('js/shared/panda-atlas.js'));
    const host = stripComments(readText('js/shared/mascot-host.js'));
    assert.equal(
      /preload\s*[=:]\s*['"]auto['"]|setAttribute\(['"]preload['"],\s*['"]auto['"]\)|\.preload\s*\|\|\s*['"]auto['"]/.test(
        atlas
      ),
      false,
      'panda-atlas.js still uses preload=auto'
    );
    assert.match(atlas, /options\.preload\s*\|\|\s*['"]metadata['"]/);
    assert.match(host, /preload:\s*['"]metadata['"]/, 'MascotHost передаёт атласу preload: metadata');
  });
});
