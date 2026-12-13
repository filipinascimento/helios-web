import { test, expect } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

test.describe('core: context, scopes, themes, overlay, pointer, focus', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await openGallery(page);
    await page.evaluate(async () => {
      const { HeliosStateManager } = await import('/src/state/HeliosStateManager.js');
      window.makeHelios = () => {
        const states = new HeliosStateManager();
        states.register(null, 'behaviors.appearance', {
          shadedEnabled: { type: 'boolean', default: false, ui: { label: 'Shaded', controller: 'toggle' } },
        });
        return { states };
      };
      window.makeScope = (props = {}) => {
        const scope = new window.__ui.lib.HeliosScope();
        Object.assign(scope, props);
        return scope;
      };
      window.makeSwitch = (props = {}) => Object.assign(new window.__ui.lib.HeliosSwitch(), props);
    });
  });
  test.afterEach(() => watch.assertClean());

  test('core-context-01: a control in each of two scopes writes only to its own instance', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const key = 'behaviors.appearance.shadedEnabled';
      const [a, b] = [window.makeHelios(), window.makeHelios()];
      const scopes = [a, b].map((helios) => window.makeScope({ helios }));
      const switches = scopes.map((scope) => scope.appendChild(window.makeSwitch({ key })));
      document.body.append(...scopes);
      await Promise.all(switches.map((element) => element.updateComplete));
      switches[0].click();
      await switches[0].updateComplete;
      return {
        a: a.states.get(key), b: b.states.get(key),
        labels: switches.map((element) => element.getAttribute('aria-label')),
        checked: switches.map((element) => element.getAttribute('aria-checked')),
        states: switches.map((element) => element.dataset.state),
      };
    });
    expect(result).toEqual({ a: true, b: false, labels: ['Shaded', 'Shaded'], checked: ['true', 'false'], states: ['changed', 'default'] });
  });

  test('core-context-02: a component moved to another scope reads the new scope', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const key = 'behaviors.appearance.shadedEnabled';
      const [a, b] = [window.makeHelios(), window.makeHelios()];
      b.states.set(key, true, { source: 'api' });
      const [first, second] = [window.makeScope({ helios: a }), window.makeScope({ helios: b })];
      const element = first.appendChild(window.makeSwitch({ key }));
      document.body.append(first, second);
      await element.updateComplete;
      const before = element.value;
      second.append(element);
      await element.updateComplete;
      const after = element.value;
      element.click();
      return { before, after, a: a.states.get(key), b: b.states.get(key) };
    });
    expect(result).toEqual({ before: false, after: true, a: false, b: false });
  });

  test('core-context-03: a nested scope overrides only the keys it sets', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const key = 'behaviors.appearance.shadedEnabled';
      const helios = window.makeHelios();
      const outer = window.makeScope({ helios, theme: 'dark' });
      const inner = window.makeScope({ theme: 'light' });
      const element = inner.appendChild(window.makeSwitch({ key }));
      outer.append(inner);
      document.body.append(outer);
      await element.updateComplete;
      await inner.updateComplete;
      element.click();
      return {
        written: helios.states.get(key),
        innerTheme: element.context('theme').resolved,
        outerTheme: inner.context('theme').resolved,
        innerAttribute: inner.getAttribute('data-helios-theme'),
        scheme: getComputedStyle(element).getPropertyValue('--helios-ui-scheme').trim(),
        display: getComputedStyle(inner).display,
      };
    });
    expect(result).toEqual({ written: true, innerTheme: 'light', outerTheme: 'dark', innerAttribute: 'light', scheme: 'light', display: 'contents' });
  });

  test('core-context-04: changing scope.helios updates every bound control in the subtree', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const key = 'behaviors.appearance.shadedEnabled';
      const [a, b] = [window.makeHelios(), window.makeHelios()];
      b.states.set(key, true, { source: 'ui' });
      const scope = window.makeScope({ helios: a });
      const element = scope.appendChild(window.makeSwitch({ key }));
      document.body.append(scope);
      await element.updateComplete;
      const before = [element.value, element.status];
      scope.helios = b;
      await scope.updateComplete;
      await element.updateComplete;
      const after = [element.value, element.status];
      b.states.set(key, false, { source: 'api' });
      await element.updateComplete;
      const followed = element.value;
      a.states.set(key, true, { source: 'api' });
      await element.updateComplete;
      scope.helios = null;
      await scope.updateComplete;
      await element.updateComplete;
      return { before, after, followed, ignoresOld: element.value, unbound: element.bound };
    });
    expect(result).toEqual({ before: [false, 'default'], after: [true, 'changed'], followed: false, ignoresOld: false, unbound: false });
  });

  test('core-context: without a provider the fallbacks apply, and a provider that appears later is picked up', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const { provide, defaultRegistry, MemorySettings } = window.__ui.lib;
      const wrapper = document.createElement('div');
      const element = wrapper.appendChild(window.makeSwitch({ label: 'Bare' }));
      document.body.append(wrapper);
      await element.updateComplete;
      const out = {
        settings: element.context('settings') === undefined,
        registry: element.context('registry') === defaultRegistry,
        strings: element.t('switch.on'),
        theme: element.context('theme').resolved,
        unknown: element.context('nothing') === undefined,
      };
      const seen = [];
      element.contextChanged = (key) => seen.push(key);
      const settings = new MemorySettings({ 'demo.on': { type: 'boolean', default: true, ui: { label: 'From store' } } });
      const stop = provide(wrapper, 'settings', settings);
      out.afterProvide = element.context('settings') === settings;
      stop();
      out.afterStop = element.context('settings') === undefined;
      out.seen = seen;
      return out;
    });
    expect(result).toEqual({ settings: true, registry: true, strings: 'On', theme: 'dark', unknown: true, afterProvide: true, afterStop: true, seen: ['settings', 'settings'] });
  });

  test('core-context: strings of a scope override single keys', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const scope = window.makeScope({ strings: { 'switch.on': 'Yes' } });
      const element = scope.appendChild(window.makeSwitch({ label: 'x' }));
      document.body.append(scope);
      await element.updateComplete;
      return [element.t('switch.on'), element.t('switch.off')];
    });
    expect(result).toEqual(['Yes', 'Off']);
  });

  test('theme-04, theme-15: a defined theme changes tokens inside its scope only, and host overrides win', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const { defineTheme } = window.__ui.lib;
      defineTheme('lab', { extends: 'dark', tokens: { accent: '#00d4ff' } });
      const inside = window.makeScope({ theme: 'lab' });
      const outside = window.makeScope({ theme: 'dark' });
      const [a, b] = [inside, outside].map((scope) => scope.appendChild(window.makeSwitch({ label: 'x' })));
      const host = document.createElement('div');
      host.className = 'host-x';
      host.append(outside);
      document.body.append(inside, host);
      await a.updateComplete;
      await b.updateComplete;
      const token = (element, name) => getComputedStyle(element).getPropertyValue(name).trim();
      const out = { inside: token(a, '--helios-ui-accent'), outside: token(b, '--helios-ui-accent'), page: token(document.body, '--helios-ui-accent') };
      defineTheme('lab', { extends: 'dark', tokens: { accent: '#ff00aa' } });
      out.redefined = token(a, '--helios-ui-accent');
      // A host rule on an ancestor: theme rules have no specificity, so one class wins.
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('.host-x helios-scope { --helios-ui-accent: red; --helios-ui-text: rgb(1, 2, 3); }');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      out.hostAccent = token(b, '--helios-ui-accent');
      out.oldTextName = getComputedStyle(b).color;
      return out;
    });
    expect(result).toEqual({ inside: '#00d4ff', outside: '#a7baff', page: '#a7baff', redefined: '#ff00aa', hostAccent: 'red', oldTextName: 'rgb(1, 2, 3)' });
  });

  test('theme-07: the auto theme follows the system colour scheme without a reload', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(async () => {
      const scope = window.makeScope({ theme: 'auto' });
      scope.id = 'auto-scope';
      scope.append(window.makeSwitch({ label: 'x' }));
      document.body.append(scope);
      await scope.updateComplete;
      window.themeEvents = [];
      scope.addEventListener('helios-theme-change', (event) => window.themeEvents.push(event.detail.resolved));
    });
    const read = () => page.evaluate(() => {
      const scope = document.getElementById('auto-scope');
      return [scope.getAttribute('data-helios-theme'), scope.getAttribute('data-helios-scheme'), getComputedStyle(scope).getPropertyValue('--helios-ui-scheme').trim()];
    });
    expect(await read()).toEqual(['dark', 'dark', 'dark']);
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(read).toEqual(['light', 'light', 'light']);
    await page.emulateMedia({ colorScheme: 'dark', contrast: 'more' });
    await expect.poll(read).toEqual(['high-contrast', 'dark', 'dark']);
    expect(await page.evaluate(() => window.themeEvents)).toEqual(['light', 'high-contrast']);
  });

  test('core-overlay-01, core-overlay-02, core-overlay-03, core-overlay-04: overlays stay in their scope', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 600 });
    const result = await page.evaluate(async () => {
      const scope = window.makeScope({ theme: 'light' });
      const anchor = document.createElement('button');
      anchor.textContent = 'Open';
      Object.assign(anchor.style, { position: 'fixed', right: '10px', top: '40px', width: '60px', height: '24px' });
      const consumer = window.makeSwitch({ label: 'x' });
      scope.append(anchor, consumer);
      document.body.append(scope);
      await consumer.updateComplete;
      let bodyAdditions = 0;
      const observer = new MutationObserver((records) => { bodyAdditions += records.reduce((sum, record) => sum + record.addedNodes.length, 0); });
      observer.observe(document.body, { childList: true });
      const overlay = consumer.context('overlay');
      const menu = document.createElement('div');
      Object.assign(menu.style, { width: '200px', height: '120px', background: 'var(--helios-ui-bg-solid)' });
      const handle = overlay.mount(menu, { anchor, placement: 'bottom-start' });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      observer.disconnect();
      const box = menu.getBoundingClientRect();
      const probe = (theme) => {
        const element = document.createElement('div');
        element.setAttribute('data-helios-theme', theme);
        element.style.background = 'var(--helios-ui-bg-solid)';
        document.documentElement.append(element);
        const color = getComputedStyle(element).backgroundColor;
        element.remove();
        return color;
      };
      const out = {
        background: getComputedStyle(menu).backgroundColor,
        lightSurface: probe('light'),
        darkSurface: probe('dark'),
        bodyAdditions,
        insideScope: scope.contains(menu),
        right: box.right,
        left: box.left,
        top: box.top,
        placement: handle.placement,
        layerLast: scope.lastElementChild.classList.contains('helios-overlay-layer'),
      };
      scope.remove();
      out.leftBehind = document.querySelectorAll('.helios-overlay-layer').length;
      return out;
    });
    expect(result.background).toBe(result.lightSurface);
    expect(result.background).not.toBe(result.darkSurface);
    expect(result.bodyAdditions).toBe(0);
    expect(result.insideScope).toBe(true);
    expect(result.right).toBeLessThanOrEqual(800 - 8);
    expect(result.left).toBe(800 - 8 - 200);
    expect(result.top).toBe(40 + 24 + 6);
    expect(result.placement).toBe('bottom-start');
    expect(result.layerLast).toBe(true);
    expect(result.leftBehind).toBe(0);
  });

  test('core-pointer-01, core-pointer-02, core-pointer-03, core-pointer-04: one drag helper for every drag', async ({ page }) => {
    await page.evaluate(() => {
      const { dragSession } = window.__ui.lib;
      const scope = window.makeScope({ theme: 'dark' });
      scope.id = 'drag-scope';
      const handle = document.createElement('div');
      handle.id = 'handle';
      Object.assign(handle.style, { position: 'fixed', left: '100px', top: '100px', width: '80px', height: '40px', background: 'gray' });
      scope.append(handle);
      document.body.append(scope);
      window.log = [];
      window.clicks = 0;
      handle.addEventListener('click', () => { window.clicks += 1; });
      handle.addEventListener('pointerdown', (event) => { window.pointerId = event.pointerId; });
      window.controller = new AbortController();
      dragSession({ signal: window.controller.signal }, handle, {
        start: ({ x, y }) => { window.log.push(`start ${x},${y}`); },
        move: ({ dx, dy }) => { window.log.push(`move ${dx},${dy}`); },
        end: ({ dx, dy, cancelled }) => { window.log.push(`end ${dx},${dy} ${cancelled}`); },
      });
    });
    const log = () => page.evaluate(() => window.log.splice(0));
    const dragging = () => page.evaluate(() => document.getElementById('drag-scope').hasAttribute('data-dragging'));
    const frame = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));

    // 01: a press and release without movement is a click.
    await page.mouse.move(120, 120);
    await page.mouse.down();
    await page.mouse.move(122, 121);
    await page.mouse.up();
    expect(await log()).toEqual([]);
    expect(await page.evaluate(() => window.clicks)).toBe(1);

    // A drag: start at the press position, moves once per frame, end once, and no click.
    await page.mouse.move(120, 120);
    await page.mouse.down();
    await page.mouse.move(130, 120);
    await page.mouse.move(150, 130);
    expect(await dragging()).toBe(true);
    await frame();
    await page.mouse.move(500, 300);
    await frame();
    await page.mouse.up();
    const first = await log();
    expect(first[0]).toBe('start 120,120');
    expect(first.at(-1)).toBe('end 380,180 false');
    expect(first.filter((line) => line.startsWith('move')).length).toBeLessThanOrEqual(3);
    expect(first).toContain('move 380,180');
    expect(await dragging()).toBe(false);
    expect(await page.evaluate(() => window.clicks)).toBe(1);

    // A press, two moves and the release within one frame: `move` is told the release position before `end`, so
    // a drag that follows the pointer ends where it was released, not where the last frame drew it.
    expect(await page.evaluate(() => {
      const handle = document.getElementById('handle');
      const send = (target, type, x, y) => target.dispatchEvent(new PointerEvent(type, { pointerId: 7, isPrimary: true, button: 0, bubbles: true, clientX: x, clientY: y }));
      window.log.length = 0;
      send(handle, 'pointerdown', 120, 120);
      send(window, 'pointermove', 170, 120);
      send(window, 'pointermove', 210, 120);
      send(window, 'pointerup', 210, 120);
      return window.log.splice(0);
    })).toEqual(['start 120,120', 'move 90,0', 'end 90,0 false']);
    await frame();
    expect(await log()).toEqual([]);

    // 02: releasing outside the window ends the session.
    await page.mouse.move(120, 120);
    await page.mouse.down();
    await page.mouse.move(160, 160);
    await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { pointerId: window.pointerId, clientX: -50, clientY: 900 })));
    expect((await log()).slice(-2)).toEqual(['move -170,780', 'end -170,780 false']);
    await page.mouse.up();

    // 03: Escape cancels.
    await page.mouse.move(120, 120);
    await page.mouse.down();
    await page.mouse.move(180, 120);
    await page.keyboard.press('Escape');
    expect((await log()).at(-1)).toBe('end 60,0 true');
    await page.mouse.up();
    expect(await log()).toEqual([]);

    // 04: the owner going away ends the session.
    await page.mouse.move(120, 120);
    await page.mouse.down();
    await page.mouse.move(120, 170);
    await page.evaluate(() => window.controller.abort());
    expect((await log()).at(-1)).toBe('end 0,50 true');
    await page.mouse.up();
    await page.mouse.move(120, 120);
    await page.mouse.down();
    await page.mouse.move(200, 200);
    await page.mouse.up();
    expect(await log()).toEqual([]);
  });

  test('core-focus: roving focus keeps one item in the tab order and arrows move it', async ({ page }) => {
    await page.evaluate(() => {
      const { rovingFocus, firstFocusable, returnFocus } = window.__ui.lib;
      const bar = document.createElement('div');
      bar.id = 'bar';
      bar.setAttribute('role', 'toolbar');
      for (const name of ['One', 'Two', 'Three', 'Four']) {
        const button = document.createElement('button');
        button.textContent = name;
        if (name === 'Three') button.disabled = true;
        bar.append(button);
      }
      const before = document.createElement('button');
      before.textContent = 'Before';
      document.body.append(before, bar);
      window.roving = rovingFocus(bar, { selector: 'button' });
      window.firstName = firstFocusable(bar).textContent;
      before.focus();
      window.restore = returnFocus();
    });
    const focused = () => page.evaluate(() => document.activeElement.textContent);
    const tabbable = () => page.evaluate(() => [...document.querySelectorAll('#bar button')].filter((button) => button.tabIndex === 0).map((button) => button.textContent));
    expect(await page.evaluate(() => window.firstName)).toBe('One');
    expect(await tabbable()).toEqual(['One']);
    await page.keyboard.press('Tab');
    expect(await focused()).toBe('One');
    await page.keyboard.press('ArrowRight');
    expect(await focused()).toBe('Two');
    await page.keyboard.press('ArrowRight');
    expect(await focused()).toBe('Four');   // the disabled item is skipped
    await page.keyboard.press('ArrowRight');
    expect(await focused()).toBe('One');    // wraps
    await page.keyboard.press('End');
    expect(await focused()).toBe('Four');
    await page.keyboard.press('Home');
    expect(await focused()).toBe('One');
    await page.keyboard.press('ArrowLeft');
    expect(await focused()).toBe('Four');
    expect(await tabbable()).toEqual(['Four']);
    expect(await page.evaluate(() => window.restore())).toBe(true);
    expect(await focused()).toBe('Before');
  });

  test('core-layout-03: the layout attributes follow the size of the element, not of the window', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    const result = await page.evaluate(async () => {
      const { observeLayoutMode } = window.__ui.lib;
      const box = document.createElement('div');
      Object.assign(box.style, { width: '700px', height: '600px' });
      document.body.append(box);
      const changes = [];
      const layout = observeLayoutMode(box, { onChange: (state) => changes.push(state.mode) });
      const read = () => [box.dataset.layout, box.hasAttribute('data-narrow'), box.hasAttribute('data-touch')];
      const wait = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const out = { small: read() };
      box.style.width = '900px';
      await wait();
      out.medium = read();
      box.style.width = '1300px';
      await wait();
      out.wide = read();
      box.style.width = '790px';
      await wait();
      out.back = read();
      layout.setForced('desktop');
      out.forced = read();
      out.modes = changes.filter((mode, index) => mode !== changes[index - 1]);
      layout.destroy();
      return out;
    });
    expect(result).toEqual({
      small: ['phone', false, true], medium: ['desktop', true, false], wide: ['desktop', false, false],
      back: ['phone', false, true], forced: ['desktop', true, false], modes: ['phone', 'desktop', 'phone', 'desktop'],
    });
  });
});
