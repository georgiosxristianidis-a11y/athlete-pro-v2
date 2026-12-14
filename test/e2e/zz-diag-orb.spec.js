// TEMP diagnostic — do not commit.
import { test, expect} from '@playwright/test';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const CPU = Number(process.env.DIAG_CPU || 1);

async function bootApp(page) {
  await page.goto(BASE);
  await page.waitForFunction(
    () => {
      const nav = document.getElementById('nav');
      return (nav && nav.offsetHeight > 0) || document.getElementById('loading')?.classList.contains('hidden');
    },
    { timeout: 12000 }
  );
  await page.evaluate(async () => {
    const { DB } = await import('/js/db.js');
    await DB.Settings.set('onboarding-complete', true);
    await DB.Settings.set('lang', 'ru');
    localStorage.setItem('ap-theme', 'dark');
    const now = Date.now();
    const day = 86_400_000;
    for (let i = 0; i < 6; i++) {
      await DB.Workouts.save({
        id: `air-seed-${i}`, type: 'push', timestamp: now - (i * 3 + 1) * day, tonnage: 4200 + i * 150,
        duration: 3200_000,
        exercises: [{ name: 'Bench Press', sets: [{ weight: 90, reps: 5, done: true }] }],
      });
    }
  });
  await page.reload();
  await page.waitForFunction(() => !!document.getElementById('nav')?.offsetHeight, { timeout: 12000 });
  await page.waitForFunction(() => !document.getElementById('onboarding-overlay'), { timeout: 8000 });
}

test.use({ launchOptions: { args: (process.env.DIAG_ARGS || '').split(' ').filter(Boolean) } });

for (let k = 0; k < 4; k++) test('diag orb averting ' + k, async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  await page.setViewportSize({ width: 390, height: 844 });
  page.on('console', (m) => console.log('[console]', m.type(), m.text()));
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await bootApp(page);
  await page.evaluate(() => {window.__orbs=[];let n=0;new MutationObserver(()=>{const o=document.getElementById('intel-hero-orb');if(o&&!o.__serial){o.__serial=++n;window.__orbs.push([performance.now()|0,'orb#'+n,!!o.querySelector('.panda-rig-canvas')]);} if(o&&o.__serial&&!o.__hadCanvas&&o.querySelector('.panda-rig-canvas')){o.__hadCanvas=1;window.__orbs.push([performance.now()|0,'canvas in orb#'+o.__serial]);}}).observe(document.body,{subtree:true,childList:true});});
  await page.evaluate(() => {
    window.__sc = [];
    const nm = (el) => (el && (el.id || (typeof el.className === 'string' && el.className) || el.nodeName)) + '';
    document.addEventListener('scroll', (e) => { const t = e.target === document ? document.scrollingElement : e.target; window.__sc.push([performance.now() | 0, 'scroll', nm(t), t.scrollTop | 0]); }, true);
    for (const fn of ['scrollIntoView', 'scrollTo', 'scrollBy', 'focus']) {
      const orig = (fn === 'focus' ? HTMLElement.prototype : Element.prototype)[fn];
      (fn === 'focus' ? HTMLElement.prototype : Element.prototype)[fn] = function (...a) {
        window.__sc.push([performance.now() | 0, fn, nm(this), JSON.stringify(a), (new Error().stack || '').split('\n').slice(2, 5).join(' | ')]);
        return orig.apply(this, a);
      };
    }
  });
  await page.evaluate(() => {window.__ev=[];['pointerover','pointerenter','pointermove','pointerout','pointerleave'].forEach(t=>document.addEventListener(t,e=>{const o=document.getElementById('intel-hero-orb');window.__ev.push([performance.now()|0,t,e.pointerType,e.clientX|0,e.clientY|0,(e.target&&(e.target.id||e.target.className))+'',o?o.classList.contains('is-averting'):null]);},true));
  });

  await page.locator('button[data-s="s-stats"]').click();
  await page.waitForSelector('#claude-fab .panda-rig-canvas', { timeout: 8000 });
  const f0 = await page.locator('#claude-fab').boundingBox();
  await page.mouse.move(f0.x + 12, f0.y + f0.height / 2);
  await expect(page.locator('#claude-fab')).toHaveClass(/is-averting/);
  await page.mouse.move(10, 10);
  await expect(page.locator('#claude-fab')).not.toHaveClass(/is-averting/);
  const fb = await page.locator('#claude-fab').boundingBox();
  await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
  await page.mouse.down();
  await expect(page.locator('#claude-fab-peek')).toBeVisible({ timeout: 5000 });
  await page.mouse.up();
  await page.locator('#claude-fab-peek .fab-peek-btn').click();
  await expect(page.locator('#s-intel')).toHaveClass(/active/, { timeout: 10000 });
  await expect(page.locator('#intel-hero-orb .panda-rig-canvas')).toHaveCount(1, { timeout: 10000 });
  const kpi = page.locator('#intel-kpi-pair .intel-kpi-block[data-kpi="readiness"]');
  await page.evaluate(() => window.__sc.push([performance.now() | 0, '--- kpi click ---']));
  console.log('kpi box', JSON.stringify(await kpi.boundingBox()));
  await kpi.click();
  await expect
    .poll(() => page.locator('#intel-hero-orb').boundingBox().then((b) => Math.round(b?.width || 0)), { timeout: 3000 })
    .toBe(140);
  const orbBox = await page.locator('#intel-hero-orb').boundingBox();
  console.log('orb box', JSON.stringify(orbBox));

  const { root } = await cdp.send('DOM.getDocument');
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#intel-hero-orb' });
  const { object } = await cdp.send('DOM.resolveNode', { nodeId });
  const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: object.objectId });
  console.log('orb listeners', JSON.stringify(listeners.map((l) => l.type)));

  const x = orbBox.x + 20, y = orbBox.y + orbBox.height / 2;
  const hit = await page.evaluate(([x, y]) => {
    const el = document.elementFromPoint(x, y);
    const path = [];
    for (let n = el; n && path.length < 6; n = n.parentElement) path.push(n.id || n.className);
    return { path, pe: el && getComputedStyle(el).pointerEvents };
  }, [x, y]);
  console.log('hit', JSON.stringify(hit));
  await page.evaluate(() => { window.__ev.push(['--- move to orb ---']); });
  await page.mouse.move(x, y);
  await page.waitForTimeout(600);
  await page.waitForTimeout(Number(process.env.DIAG_WAIT||0));
  const st = await page.evaluate(() => ({
    cls: document.getElementById('intel-hero-orb').className,
    ev: window.__ev.slice(-40),
  }));
  console.log('after move', JSON.stringify(st.cls));
  console.log('orbs', JSON.stringify(await page.evaluate(() => [window.__orbs, document.getElementById('intel-hero-orb').__serial, performance.now()|0])));
  for (const e of await page.evaluate(() => window.__sc)) console.log('  sc', JSON.stringify(e));
  if (!process.env.DIAG_QUIET) for (const e of st.ev) console.log('  ev', JSON.stringify(e));
});
