// @ts-check
/**
 * F-10 — системный Back / Escape закрывают Athlete Room, а не экран под ней.
 *
 * На baseline (оверлей не в history, popstate всегда зовёт Nav.go) этот файл
 * красный: иначе он мерил бы «модуль импортируется», а не баг.
 */
import { describe, test, before, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function classList() {
  const s = new Set();
  return {
    add: (c) => s.add(c),
    remove: (c) => s.delete(c),
    contains: (c) => s.has(c),
    toggle: (c, force) => {
      const on = force ?? !s.has(c);
      on ? s.add(c) : s.delete(c);
      return on;
    },
  };
}

function makeEl(id) {
  return {
    id,
    classList: classList(),
    isConnected: true,
    scrollTop: 0,
    style: {},
    innerHTML: '',
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 800 }),
    contains(node) {
      return node === this;
    },
  };
}

const home = makeEl('s-home');
const train = makeEl('s-train');
const stats = makeEl('s-stats');
const overlay = makeEl('athlete-room');
home.classList.add('active');

/** Что возвращает elementFromPoint — перекрытие судим попаданием, не z-index. */
let hit = home;

/** @type {{ screen?: string, overlay?: string }[]} */
let stack = [{ screen: 's-home' }];
/** UX-1f: настоящий history.back() асинхронный — pop приходит задачей позже. */
let asyncBack = false;

const win = new EventTarget();
Object.defineProperty(globalThis, 'window', {
  value: win,
  writable: true,
  configurable: true,
});
Object.defineProperty(globalThis, 'history', {
  value: {
    get state() {
      return stack[stack.length - 1] ?? null;
    },
    replaceState(s) {
      stack[stack.length - 1] = { ...s };
    },
    pushState(s) {
      stack.push({ ...s });
    },
    back() {
      const run = () => {
        if (stack.length <= 1) return;
        stack.pop();
        const ev = new Event('popstate');
        Object.defineProperty(ev, 'state', { value: this.state });
        win.dispatchEvent(ev);
      };
      if (asyncBack) setTimeout(run, 0);
      else run();
    },
  },
  writable: true,
  configurable: true,
});
Object.defineProperty(globalThis, 'document', {
  value: {
    getElementById(id) {
      if (id === 's-home') return home;
      if (id === 's-train') return train;
      if (id === 's-stats') return stats;
      if (id === 'athlete-room') return overlay;
      return null;
    },
    querySelectorAll() {
      return [];
    },
    querySelector(sel) {
      return String(sel).includes('rel="stylesheet"') ? {} : null;
    },
    elementFromPoint() {
      return hit;
    },
    body: { style: {}, appendChild() {} },
    createElement() {
      return makeEl('');
    },
    addEventListener() {},
    removeEventListener() {},
  },
  writable: true,
  configurable: true,
});

const { Nav } = await import('../js/shell.js');

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function openRoom() {
  overlay.classList.add('open');
  overlay.style.zIndex = '4000';
  hit = overlay;
  let closed = false;
  Nav.registerOverlay({
    id: 'athlete-room',
    el: overlay,
    close() {
      closed = true;
      overlay.classList.remove('open');
      Nav.unregisterOverlay('athlete-room');
    },
  });
  return {
    wasClosed: () => closed,
  };
}

before(async () => {
  await Nav.go('s-home');
});

afterEach(async () => {
  asyncBack = false;
  await new Promise((r) => setTimeout(r, 5));
  overlay.classList.remove('open');
  overlay.style.zIndex = '';
  hit = home;
  Nav.unregisterOverlay('athlete-room');
  await Nav.go('s-home');
  stack.length = 0;
  stack.push({ screen: 's-home' });
});

describe('F-10 overlay back — covering Athlete Room', () => {
  test('Back closes the room and leaves s-train in place', async () => {
    await Nav.go('s-train');
    const room = openRoom();
    assert.equal(Nav.current(), 's-train');

    history.back();
    await flush();

    assert.equal(room.wasClosed(), true, 'оверлей должен закрыться');
    assert.equal(Nav.current(), 's-train', 'экран под комнатой не листается');
    assert.equal(overlay.classList.contains('open'), false);
  });

  test('second Back after close navigates to the previous screen', async () => {
    await Nav.go('s-train');
    openRoom();

    history.back();
    await flush();
    assert.equal(Nav.current(), 's-train');

    history.back();
    await flush();
    assert.equal(Nav.current(), 's-home');
  });

  test('Escape closes the covering room the same way Back does', async () => {
    await Nav.go('s-train');
    const room = openRoom();

    const ev = new Event('keydown', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'key', { value: 'Escape' });
    win.dispatchEvent(ev);
    await flush();

    assert.equal(room.wasClosed(), true);
    assert.equal(Nav.current(), 's-train');
  });

  test('high z-index without a hit is not covering — Back does not close the room', async () => {
    await Nav.go('s-train');
    overlay.classList.add('open');
    overlay.style.zIndex = '99999';
    hit = train;
    let closed = false;
    Nav.registerOverlay({
      id: 'athlete-room',
      el: overlay,
      close() {
        closed = true;
        overlay.classList.remove('open');
        Nav.unregisterOverlay('athlete-room');
      },
    });

    history.back();
    await flush();

    assert.equal(closed, false, 'без попадания elementFromPoint слой не закрываем');
    assert.equal(Nav.current(), 's-train', 'первый Back снимает запись оверлея, экран не листает');
  });

  test('after Back closes the room, an immediate tab change is not dropped', async () => {
    await Nav.go('s-train');
    openRoom();
    history.back();
    await Nav.go('s-stats');
    assert.equal(Nav.current(), 's-stats');
  });
});

describe('F-10 overlay back — wiring', () => {
  test('Athlete Room registers with the shell overlay registry', () => {
    const src = fs.readFileSync(path.join(ROOT, 'js', 'shared', 'athlete-room.js'), 'utf8');
    assert.match(src, /registerOverlay/, 'open() должен звать Nav.registerOverlay');
    assert.match(src, /unregisterOverlay/, 'close() должен звать Nav.unregisterOverlay');
  });

  test('Nav exposes the overlay registry', () => {
    assert.equal(typeof Nav.registerOverlay, 'function');
    assert.equal(typeof Nav.unregisterOverlay, 'function');
  });
});

describe('UX-1f sheet chain — async back() of the closed sheet', () => {
  const tick = () => new Promise((r) => setTimeout(r, 5));

  function openSheet(id) {
    const el = makeEl(id);
    hit = el;
    const st = { closed: false };
    Nav.registerOverlay({
      id,
      el,
      close() {
        st.closed = true;
        el.isConnected = false;
        Nav.unregisterOverlay(id);
      },
    });
    return { el, st, closeByButton: () => { el.isConnected = false; Nav.unregisterOverlay(id); } };
  }

  test('menu -> replace: own back() of the menu does not close the replace sheet', async () => {
    asyncBack = true;
    await Nav.go('s-train');
    const menu = openSheet('exercise-menu');
    menu.closeByButton();
    const repl = openSheet('replace');
    await tick();
    assert.equal(repl.st.closed, false, 'свой pop меню не закрывает второй лист');
    assert.equal(history.state?.overlay, 'replace', 'у второго листа есть своя запись');

    history.back();
    await tick();
    assert.equal(repl.st.closed, true, 'первый Back закрывает замену');
    assert.equal(Nav.current(), 's-train');

    history.back();
    await tick();
    assert.equal(Nav.current(), 's-home', 'второй Back листает экран — мёртвой записи нет');
  });

  test('stacked sheets: Back closes only the top one, then the next one', async () => {
    asyncBack = true;
    await Nav.go('s-train');
    const a = openSheet('a');
    const b = openSheet('b');
    history.back();
    await tick();
    assert.equal(b.st.closed, true);
    assert.equal(a.st.closed, false, 'нижний лист жив');
    hit = a.el;
    history.back();
    await tick();
    assert.equal(a.st.closed, true, 'второй Back закрывает нижний');
    assert.equal(Nav.current(), 's-train');
  });

  test('close by button then tab change: the screen push survives the in-flight back()', async () => {
    asyncBack = true;
    await Nav.go('s-train');
    const m = openSheet('exercise-menu');
    m.closeByButton();
    await Nav.go('s-stats');
    await tick();
    assert.equal(Nav.current(), 's-stats');
    assert.equal(history.state?.screen, 's-stats', 'запись экрана не снята своим back()');
  });
});

describe('UX-1f wiring', () => {
  test('exercise menu attaches to the shared sheet helper', () => {
    const src = fs.readFileSync(path.join(ROOT, 'js', 'workout.view', 'handlers.js'), 'utf8');
    assert.match(src, /attachSheet\(overlay, \{ id: 'exercise-menu' \}\)/);
    assert.doesNotMatch(src, /on\('wo:closeModal', \(el\) => el\.closest\('\.modal-overlay'\)\?\.remove\(\)\)/);
  });
});

/* BACK-1: каждый `.modal-overlay` обязан встать в реестр «назад». */
const JS_DIR = path.join(ROOT, 'js');
const CREATE = /(?:className\s*=\s*|node\('div',\s*)['"`]modal-overlay/g;
const ATTACH = /\b(?:attachSheet|registerOverlay\??\.?)\(/g;

/**
 * BACK-1, часть 2: листы вне тренировки, ещё не в реестре (файл -> сколько).
 * Сверка точная: новый лист без регистрации красный, подключённый — вычеркнуть.
 */
const PART_2 = {
  'ai-consent.view.js': 1,
  'ai-settings.view.js': 1,
  'analytics.all-exercises.js': 1,
  'analytics.view.js': 3,
  'body-stats.js': 1,
  'dashboard.js': 1,
  'journal.view.js': 1,
  'privacy.view.js': 2,
};

test('BACK-1: на каждый созданный лист есть регистрация', () => {
  /** @type {Record<string, number>} */
  const missing = {};
  for (const f of /** @type {string[]} */ (fs.readdirSync(JS_DIR, { recursive: true }))) {
    if (!f.endsWith('.js') || f.endsWith('sheet.js')) continue;
    const src = fs.readFileSync(path.join(JS_DIR, f), 'utf8');
    const made = src.match(CREATE)?.length ?? 0;
    const reg = src.match(ATTACH)?.length ?? 0;
    if (made > reg) missing[f.replaceAll('\\', '/')] = made - reg;
  }
  assert.deepEqual(missing, PART_2, 'лист без attachSheet: «назад» уведёт экран под ним');
});
