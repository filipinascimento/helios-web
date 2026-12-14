// The Scene & effects view: docs/ui/spec/12_views_appearance_and_output.md, section 4.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance with the interface over it and the Scene panel open. The interface is `window.__shell`.
async function openScene(page, { mode = '2d', open = {}, width = 1000, height = 700 } = {}) {
  await page.goto(`/tests/fixtures/ui-engine.html?renderer=webgl&mode=${mode}`);
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
  await page.evaluate(async ([open]) => {
    const { lib, helios } = window.__ui;
    window.__shell = new lib.HeliosUI({ helios, preset: 'panels', layout: 'desktop', shortcuts: false });
    await window.__shell.ready;
    window.__shell.open('scene', open);
    await window.__shell.panel('scene').updateComplete;
  }, [open]);
  await frames(page);
  return page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Scene & effects' }) });
}

// What the rows of the shown tab say: [label, key, control, hidden].
const rows = (page, selector = '.helios-panel') => page.evaluate((selector) => [...document.querySelector(selector).querySelectorAll('.helios-setting')]
  .map((row) => [row.labelText, row.key, row.controlElement?.localName ?? 'none', !row.checkVisibility()]), selector);

const state = (page, key) => page.evaluate((key) => window.__ui.helios.states.get(key), key);

test.describe('scene view', () => {
  test('the panel has the title, the tabs, the sections and the groups of the specification', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openScene(page);
    await expect(panel.getByRole('tab')).toHaveText(['Scene', 'Camera', 'Rendering']);
    expect(await page.evaluate(() => {
      const { lib } = window.__ui;
      const spec = window.__shell.panels.get('scene');
      const panel = window.__shell.panel('scene');
      return {
        spec: [spec.name, spec.shortName, spec.group, spec.icon, spec.width, Object.keys(spec.sections), spec.requires, spec.view === lib.HeliosSceneView],
        view: [panel.viewInstance.localName, panel.viewInstance instanceof lib.HeliosView],
        groups: [...panel.querySelectorAll('.helios-setting-group')].map((group) => [group.resolvedGroupId, group.heading, group.section]),
        builtin: lib.BUILTIN_VIEWS.includes(lib.HeliosSceneView),
      };
    })).toEqual({
      spec: ['Scene & effects', 'Scene', 'View', 'scene', 322, ['shading', 'occlusion', 'camera'], ['helios'], true],
      view: ['helios-scene-view', true],
      groups: [['canvas', 'Canvas', ''], ['shading', 'Shading', 'shading'], ['occlusion', 'Ambient occlusion', 'occlusion']],
      builtin: true,
    });
    expect(await rows(page)).toEqual([
      ['Background', 'behaviors.appearance.background', 'helios-color-field', false],
      ['Blending', 'behaviors.appearance.edgeTransparencyMode', 'helios-select', false],
      ['Interface theme', 'ui.theme', 'helios-segmented', true],
      ['Light direction', 'behaviors.appearance.shadedLightDirection', 'helios-direction-globe', true],
      ['Light color', 'behaviors.appearance.shadedLightColor', 'helios-color-field', true],
      ['Diffuse intensity', 'behaviors.appearance.shadedDiffuseStrength', 'helios-value-control', true],
      ['Shade nodes', 'behaviors.appearance.shadedNodes', 'helios-switch', true],
      ['Shade edges', 'behaviors.appearance.shadedEdges', 'helios-switch', true],
      ['Ambient top', 'behaviors.appearance.shadedAmbientTopColor', 'helios-color-field', true],
      ['Ambient bottom', 'behaviors.appearance.shadedAmbientBottomColor', 'helios-color-field', true],
      ['Ambient intensity', 'behaviors.appearance.shadedAmbientStrength', 'helios-value-control', true],
      ['Specular color', 'behaviors.appearance.shadedSpecularColor', 'helios-color-field', true],
      ['Specular intensity', 'behaviors.appearance.shadedSpecularStrength', 'helios-value-control', true],
      ['Shininess', 'behaviors.appearance.shadedShininess', 'helios-value-control', true],
      ['Strength', 'behaviors.appearance.ambientOcclusionStrength', 'helios-value-control', true],
      ['Radius', 'behaviors.appearance.ambientOcclusionRadius', 'helios-value-control', true],
      ['Mode', 'behaviors.appearance.ambientOcclusionMode', 'helios-select', true],
      ['Quality', 'behaviors.appearance.ambientOcclusionQuality', 'helios-select', true],
      ['Include nodes', 'behaviors.appearance.ambientOcclusionNodes', 'helios-switch', true],
      ['Include edges', 'behaviors.appearance.ambientOcclusionEdges', 'helios-switch', true],
      ['Bias', 'behaviors.appearance.ambientOcclusionBias', 'helios-value-control', true],
      ['Intensity scale', 'behaviors.appearance.ambientOcclusionIntensityScale', 'helios-value-control', true],
      ['Intensity shift', 'behaviors.appearance.ambientOcclusionIntensityShift', 'helios-value-control', true],
    ]);
    // The names of the options are the view's, over the values the engine lists.
    expect(await page.evaluate(() => {
      const panel = window.__shell.panel('scene');
      const options = (key) => [...panel.querySelectorAll('.helios-setting')].find((row) => row.key === key).controlElement.options.map((option) => `${option.value}=${option.label}`);
      return [options('behaviors.appearance.edgeTransparencyMode'), options('behaviors.appearance.ambientOcclusionMode'), options('behaviors.appearance.ambientOcclusionQuality'), options('ui.theme').slice(0, 3)];
    })).toEqual([
      ['alpha=Alpha', 'weighted=Smooth', 'additive=Additive', 'screen=Screen', 'max=Max', 'additive-normalized=Additive (normalized)', 'additive-tonemapped=Additive (tonemapped)', 'additive-normalized-bright=Additive (normalized bright)'],
      ['fast=Fast SSAO', 'smooth=Smooth SSAO'],
      ['low=Low', 'medium=Medium', 'high=High', 'ultra=Ultra'],
      ['auto=Auto', 'light=Light', 'dark=Dark'],
    ]);
    await panel.getByRole('tab', { name: 'Camera' }).click();
    expect(await rows(page)).toEqual([
      ['Keep graph in view', 'camera.controls.autoFit', 'helios-switch', false],
      ['Fit interval (ms)', 'camera.controls.autoFitIntervalMs', 'helios-value-control', true],
      ['Animate moves', 'camera.controls.animation', 'helios-switch', true],
      ['Duration (ms)', 'camera.controls.animationDurationMs', 'helios-value-control', true],
      ['Orbit', 'camera.controls.orbit', 'helios-switch', true],
      ['Turns per second', 'camera.controls.orbitSpeed', 'helios-value-control', true],
      ['Direction', 'camera.controls.orbitDirection', 'helios-select', true],
      ['Orbit axis', 'camera.controls.orbitAxis', 'helios-direction-globe', true],
    ]);
    await panel.getByRole('tab', { name: 'Rendering' }).click();
    expect(await rows(page)).toEqual([
      ['Supersampling', 'behaviors.appearance.supersampling', 'helios-select', false],
      ['Semantic zoom exponent', 'behaviors.appearance.semanticZoomExponent', 'helios-value-control', false],
      ['Blend nodes', 'behaviors.appearance.nodeBlendWithEdges', 'helios-switch', false],
      ['Edge depth write', 'behaviors.appearance.edgeDepthWrite', 'helios-switch', false],
      ['Clamp edge widths', 'behaviors.appearance.edgeWidthClampToNodeDiameter', 'helios-switch', false],
      ['Fast edge lines', 'behaviors.appearance.edgeFastRendering', 'helios-switch', false],
      ['Adaptive edges', 'behaviors.appearance.edgeAdaptiveQualityEnabled', 'helios-switch', false],
      ['Slow frame threshold (ms)', 'behaviors.appearance.edgeAdaptiveQualitySlowFrameThresholdMs', 'helios-value-control', true],
      ['Consecutive slow frames', 'behaviors.appearance.edgeAdaptiveQualitySlowFrameConsecutiveFrames', 'helios-value-control', true],
      ['Probe interval (ms)', 'behaviors.appearance.edgeAdaptiveQualityProbeIntervalMs', 'helios-value-control', true],
      ['Interaction hold (ms)', 'behaviors.appearance.edgeAdaptiveQualityInteractionHoldMs', 'helios-value-control', true],
      ['Fast during camera motion', 'behaviors.appearance.edgeAdaptiveQualityFastDuringCamera', 'helios-switch', true],
      ['Fast during layout', 'behaviors.appearance.edgeAdaptiveQualityFastDuringLayout', 'helios-switch', true],
    ]);
    expect(await page.evaluate(() => {
      const options = [...window.__shell.panel('scene').querySelectorAll('.helios-setting')].find((row) => row.key === 'behaviors.appearance.supersampling').controlElement.options;
      return options.map((option) => `${option.value}=${option.label}`);
    })).toEqual(['off=Off', 'auto=Auto', '2x=2×']);
    watch.assertClean();
  });

  test('views-scene-01: one switch named for the dimension; End and a click turn 3D on, Home and Space turn it off; the Camera tab then shows Distance', async ({ page, browserName }) => {
    const watch = watchPage(page);
    const panel = await openScene(page);
    const dimension = panel.getByRole('switch', { name: /^Dimension/ });
    await expect(dimension).toHaveCount(1);
    await expect(dimension).toHaveAttribute('aria-checked', 'false');
    const mode = () => page.evaluate(() => window.__ui.helios.mode());
    await dimension.focus();
    await page.keyboard.press('End');
    await expect.poll(mode).toBe('3d');
    await expect(dimension).toHaveAttribute('aria-checked', 'true');
    await expect(dimension).toHaveAccessibleName(/3D/);
    // The key holds what the engine shows, as a change of the user.
    await expect.poll(() => state(page, 'scene.dimension')).toBe('3d');
    await expect.poll(() => page.evaluate(() => window.__ui.helios.states.status('scene.dimension').state)).not.toBe('default');
    await page.keyboard.press('Home');
    await expect.poll(mode).toBe('2d');
    await expect(dimension).toHaveAttribute('aria-checked', 'false');
    await dimension.click();
    await expect.poll(mode).toBe('3d');
    await expect(dimension).not.toHaveAttribute('aria-busy', 'true');
    // A choice made while the view is still switching is not lost: the last one is where the view ends.
    await page.evaluate(() => {
      const control = document.querySelector('.helios-mode-switch');
      control.commit('2d');
      control.commit('3d');
      control.commit('2d');
    });
    await expect.poll(mode).toBe('2d');
    await expect(dimension).toHaveAttribute('aria-checked', 'false');
    await expect(dimension).not.toHaveAttribute('aria-busy', 'true');
    await dimension.click();
    await expect.poll(mode).toBe('3d');
    if (browserName !== 'webkit') {
      await dimension.focus();
      await page.keyboard.press('Space');
      await expect.poll(mode).toBe('2d');
      await dimension.click();
      await expect.poll(mode).toBe('3d');
    }
    // A switch from code shows in the row.
    await page.evaluate(() => { window.__ui.helios.setMode('2d', { animate: false }); });
    await expect(dimension).toHaveAttribute('aria-checked', 'false');
    await page.evaluate(() => { window.__shell.commands.run('view.dimension', '3d'); });
    await expect(dimension).toHaveAttribute('aria-checked', 'true');
    // The Camera tab shows the pose field of the dimension.
    await panel.getByRole('tab', { name: 'Camera' }).click();
    await expect(panel.getByText('Distance', { exact: true })).toBeVisible();
    await expect(panel.getByText('Zoom', { exact: true })).toBeHidden();
    await page.evaluate(() => { window.__ui.helios.setMode('2d', { animate: false }); });
    await expect(panel.getByText('Zoom', { exact: true })).toBeVisible();
    await expect(panel.getByText('Distance', { exact: true })).toBeHidden();
    watch.assertClean();
  });

  test('views-scene-02: every bound row of the three tabs changes its state key and the engine\'s accessor of the same name', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openScene(page, { mode: '3d' });
    const checked = [];
    for (const tab of ['Scene', 'Camera', 'Rendering']) {
      await panel.getByRole('tab', { name: tab }).click();
      await frames(page, 2);
      const result = await page.evaluate(async () => {
        const helios = window.__ui.helios;
        const panel = window.__shell.panel('scene');
        const close = (a, b) => (Array.isArray(a) && Array.isArray(b)
          ? a.length === b.length && a.every((value, index) => Math.abs(value - b[index]) < 1e-6)
          : (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 : a === b));
        const out = [];
        for (const row of panel.querySelectorAll('.helios-setting')) {
          const key = row.key;
          if (key === 'ui.theme') continue;   // the theme of the interface: its own check
          await row.updateComplete;
          const control = row.controlElement;
          const before = helios.states.get(key);
          let next;
          if (typeof before === 'boolean') next = !before;
          else if (typeof before === 'number' && control.options?.length) next = control.options.find((option) => option.value !== before).value;
          else if (typeof before === 'number') next = Number((before + (Number(control.step) || 1) * 3).toFixed(4));
          else if (typeof before === 'string') next = control.options.find((option) => option.value !== before).value;
          else if (control.localName === 'helios-direction-globe') next = [0, 0.6, 0.8];
          else if (Array.isArray(before)) next = [0.25, 0.5, 0.75, before[3] ?? 1];
          control.commit(next);
          await new Promise((resolve) => requestAnimationFrame(() => resolve()));
          const stored = helios.states.get(key);
          const name = key.split('.').pop();
          const engine = key.startsWith('camera.controls.') ? helios.cameraControls()[name] : helios[name]();
          const engineValue = ArrayBuffer.isView(engine) ? Array.from(engine) : engine;
          out.push([key, close(stored, next), close(Array.isArray(next) ? engineValue.slice(0, next.length) : engineValue, next)]);
        }
        return out;
      });
      checked.push(...result);
    }
    expect(checked.filter(([, stored, engine]) => !(stored && engine))).toEqual([]);
    // Every key the tables of the specification list, but for the theme.
    expect(checked).toHaveLength(43);
    watch.assertClean();
  });

  test('views-scene-03: with shading off the rows below are hidden and keep their values; the power row reads Off and On', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openScene(page);
    const shading = panel.getByRole('group', { name: 'Shading' });
    const power = shading.getByRole('switch', { name: 'Enable shading' });
    await expect(power).toHaveAttribute('aria-checked', 'false');
    await expect(shading.getByText('Off', { exact: true })).toBeVisible();
    await expect(shading.getByText('Diffuse intensity')).toBeHidden();
    await power.click();
    await expect(shading.getByText('On', { exact: true })).toBeVisible();
    await expect(shading.getByText('Diffuse intensity')).toBeVisible();
    expect(await page.evaluate(() => window.__ui.helios.shadedEnabled())).toBe(true);
    // A value set while on is kept while off.
    await page.evaluate(() => { window.__ui.helios.states.set('behaviors.appearance.shadedDiffuseStrength', 1.4); });
    const diffuse = shading.getByRole('spinbutton', { name: 'Diffuse intensity' });
    await expect(diffuse).toHaveValue('1.4');
    await page.evaluate(() => { window.__row = document.querySelector('.helios-setting[key="behaviors.appearance.shadedDiffuseStrength"]'); });
    await power.click();
    await expect(shading.getByText('Diffuse intensity')).toBeHidden();
    await power.click();
    await expect(diffuse).toHaveValue('1.4');
    // The same row as before: nothing was built again.
    expect(await page.evaluate(() => window.__row === document.querySelector('.helios-setting[key="behaviors.appearance.shadedDiffuseStrength"]') && window.__row.isConnected)).toBe(true);
    // The light is in view space: its globe has no basis.
    expect(await page.evaluate(() => {
      const globe = document.querySelector('.helios-setting[key="behaviors.appearance.shadedLightDirection"]').controlElement;
      return [globe.mode, globe.basis];
    })).toEqual(['light', null]);
    watch.assertClean();
  });

  test('views-scene-04: Shading opens as a panel of its own; its switch still drives the engine; closing returns the group', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openScene(page);
    await panel.getByRole('button', { name: 'Open Shading as a separate panel' }).click();
    const own = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Shading', exact: true }) }).last();
    await expect(own.getByRole('switch', { name: 'Enable shading' })).toBeVisible();
    await expect(panel.getByRole('switch', { name: 'Enable shading' })).toHaveCount(0);
    await own.getByRole('switch', { name: 'Enable shading' }).click();
    expect(await page.evaluate(() => window.__ui.helios.shadedEnabled())).toBe(true);
    await expect(own.getByText('Diffuse intensity')).toBeVisible();
    expect(await page.evaluate(() => window.__shell.isOpen('shading'))).toBe(true);
    await page.evaluate(() => { window.__shell.close('shading'); });
    await expect(panel.getByRole('switch', { name: 'Enable shading' })).toHaveAttribute('aria-checked', 'true');
    await expect(panel.getByText('Diffuse intensity')).toBeVisible();
    watch.assertClean();
  });

  test('views-scene-05: the fold "3D orbit" has an address; in 2D it offers the way to 3D', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openScene(page, { open: { tab: 'camera', params: { focus: 'orbit-axis' } } });
    await expect(panel.getByRole('tab', { name: 'Camera' })).toHaveAttribute('aria-selected', 'true');
    const fold = panel.locator('.helios-disclosure').filter({ hasText: '3D orbit' });
    await expect.poll(() => fold.evaluate((element) => element.isOpen)).toBe(true);
    const toThree = fold.getByRole('button', { name: 'Switch to 3D' });
    await expect(toThree).toBeVisible();
    await expect(fold.getByText('Turns per second')).toBeHidden();
    await toThree.click();
    await expect.poll(() => page.evaluate(() => window.__ui.helios.mode())).toBe('3d');
    await expect(toThree).toBeHidden();
    await expect(fold.getByText('Turns per second')).toBeVisible();
    await expect(fold.getByRole('switch', { name: 'Orbit' })).toBeVisible();
    // The same fold as before the switch, still open: the group was not drawn again.
    expect(await fold.evaluate((element) => [element.isOpen, element.isConnected])).toEqual([true, true]);
    // An address is followed once: a fold the user closed stays closed when the tab is drawn again.
    await fold.locator('.helios-disclosure__summary').click();
    await expect.poll(() => fold.evaluate((element) => element.isOpen)).toBe(false);
    await page.evaluate(() => { window.__shell.panel('scene').refresh('network'); });
    await frames(page, 4);
    expect(await panel.locator('.helios-disclosure').filter({ hasText: '3D orbit' }).evaluate((element) => element.isOpen)).toBe(false);
    // Opened again with the address: the fold is open.
    await page.evaluate(() => { window.__shell.open('scene', { tab: 'camera', params: { focus: 'orbit-axis' } }); });
    await expect.poll(() => panel.locator('.helios-disclosure').filter({ hasText: '3D orbit' }).evaluate((element) => element.isOpen)).toBe(true);
    watch.assertClean();
  });

  test('views-scene-06: the orbit axis is stored in world space and shown in view space; a camera turn changes what the globe shows, not the axis', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openScene(page, { mode: '3d', open: { tab: 'camera', params: { focus: 'orbit-axis' } } });
    await expect(panel.locator('.helios-setting-row__text', { hasText: 'Orbit axis' })).toBeVisible();
    const read = () => page.evaluate(() => {
      const helios = window.__ui.helios;
      const globe = document.querySelector('.helios-setting[key="camera.controls.orbitAxis"]').controlElement;
      const round = (vector) => Array.from(vector, (value) => Math.round(value * 1000) / 1000 + 0);
      return { stored: round(helios.cameraControls().orbitAxis), shown: round(globe.viewDirection), mode: globe.mode, basis: typeof globe.basis?.toView };
    });
    // The camera of a new 3D view is turned: the globe shows the vertical axis from where the viewer stands.
    const first = await read();
    expect(first).toMatchObject({ stored: [0, 1, 0], mode: 'axis', basis: 'function' });
    expect(first.shown).not.toEqual([0, 1, 0]);
    // An unturned camera: view space is world space.
    await page.evaluate(() => {
      const helios = window.__ui.helios;
      helios.cameraControls({ autoFit: false });
      helios.setCameraPose({ rotation: [0, 0, 0, 1] }, { source: 'ui' });
    });
    await frames(page, 4);
    expect(await read()).toMatchObject({ stored: [0, 1, 0], shown: [0, 1, 0] });
    // The camera turns a quarter about the vertical axis: the right of the screen is now the world's -z.
    await page.evaluate(() => {
      const half = Math.SQRT1_2;
      window.__ui.helios.setCameraPose({ rotation: [0, half, 0, half] }, { source: 'ui' });
    });
    await frames(page, 4);
    const basis = await page.evaluate(() => {
      const { right, up, forward } = window.__ui.helios.cameraBasis();
      const round = (vector) => vector.map((value) => Math.round(value * 1000) / 1000 + 0);
      return { right: round(right), up: round(up), forward: round(forward) };
    });
    expect(basis).toEqual({ right: [0, 0, -1], up: [0, 1, 0], forward: [-1, 0, 0] });
    expect(await read()).toMatchObject({ stored: [0, 1, 0], shown: [0, 1, 0] });
    // The user aims the axis at the right of the screen: what is stored is the world direction of the screen's right.
    await page.evaluate(() => {
      document.querySelector('.helios-setting[key="camera.controls.orbitAxis"]').controlElement.commit(window.__ui.helios.cameraBasis().right);
    });
    await frames(page, 2);
    expect((await read()).stored).toEqual(basis.right);
    expect((await read()).shown).toEqual([1, 0, 0]);
    // The camera turns back: the stored axis stays, and the globe shows it from the new side, pointing away from the viewer.
    await page.evaluate(() => { window.__ui.helios.setCameraPose({ rotation: [0, 0, 0, 1] }, { source: 'ui' }); });
    await frames(page, 4);
    expect(await read()).toMatchObject({ stored: [0, 0, -1], shown: [0, 0, -1] });
    watch.assertClean();
  });

  test('views-scene-08: the Camera group as a panel of its own follows the controls set from code; closing it removes what it listened to', async ({ page }) => {
    const watch = watchPage(page);
    await openScene(page, { mode: '3d' });
    await page.evaluate(() => {
      const helios = window.__ui.helios;
      window.__listeners = () => helios._listeners?.get?.('camera:move')?.size ?? helios.listenerCount?.('camera:move') ?? null;
      window.__before = window.__listeners();
      window.__shell.open('camera', { place: 'left', pin: true });
    });
    const own = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Camera', exact: true }) }).last();
    await expect(own.getByRole('switch', { name: 'Keep graph in view' })).toHaveAttribute('aria-checked', 'true');
    await page.evaluate(() => { window.__ui.helios.cameraControls({ autoFit: false, orbit: true, orbitSpeed: 0.4, orbitAxis: [1, 0, 0] }); });
    await expect(own.getByRole('switch', { name: 'Keep graph in view' })).toHaveAttribute('aria-checked', 'false');
    await own.getByText('3D orbit').click();
    await expect(own.getByRole('switch', { name: 'Orbit' })).toHaveAttribute('aria-checked', 'true');
    await expect(own.getByRole('spinbutton', { name: 'Turns per second' })).toHaveValue('0.4');
    expect(await page.evaluate(() => Array.from(document.querySelector('.helios-setting[key="camera.controls.orbitAxis"]').controlElement.value))).toEqual([1, 0, 0]);
    await page.evaluate(() => { window.__ui.helios.cameraControls({ orbit: false }); });
    await page.evaluate(() => { window.__shell.close('camera'); window.__shell.close('scene'); });
    await frames(page, 3);
    expect(await page.evaluate(() => [window.__before, window.__listeners()])).toEqual(await page.evaluate(() => [window.__before, window.__before]));
    watch.assertClean();
  });

  test('views-scene-09: the Zoom value follows the camera within 200 milliseconds, and not while its field has focus; a typed zoom moves the camera', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openScene(page, { open: { tab: 'camera' } });
    const zoom = panel.getByRole('spinbutton', { name: 'Zoom' });
    await expect(zoom).toBeVisible();
    const shown = async () => Number(await zoom.inputValue());
    await page.evaluate(() => {
      const helios = window.__ui.helios;
      helios.cameraControls({ autoFit: false });
      helios.setCameraPose({ zoom: 2.5 }, { source: 'ui' });
    });
    await expect.poll(shown, { timeout: 1000 }).toBeCloseTo(2.5, 2);
    // Many moves in a row: the row follows at most every 100 milliseconds, and ends on the last value.
    await page.evaluate(async () => {
      const helios = window.__ui.helios;
      for (let step = 1; step <= 12; step += 1) {
        helios.setCameraPose({ zoom: 2.5 + step * 0.1 }, { source: 'ui' });
        await new Promise((resolve) => setTimeout(resolve, 8));
      }
    });
    await expect.poll(shown, { timeout: 1000 }).toBeCloseTo(3.7, 2);
    // With focus in the field the camera does not write over what is typed.
    await zoom.focus();
    await page.evaluate(() => { window.__ui.helios.setCameraPose({ zoom: 6 }, { source: 'ui' }); });
    await page.waitForTimeout(260);
    expect(await shown()).toBeCloseTo(3.7, 2);
    await zoom.fill('1.5');
    await zoom.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__ui.helios.cameraPose().zoom)).toBeCloseTo(1.5, 3);
    // A zoom the user typed is kept: the view is no longer fitted by itself.
    await page.evaluate(() => { window.__ui.helios.cameraControls({ autoFit: true }); });
    await zoom.fill('2');
    await zoom.press('Enter');
    expect(await page.evaluate(() => window.__ui.helios.cameraControls().autoFit)).toBe(false);
    // "Fit network" frames once.
    await panel.getByRole('button', { name: 'Fit network' }).click();
    await expect.poll(() => page.evaluate(() => Math.abs(window.__ui.helios.cameraPose().zoom - 2) > 0.01)).toBe(true);
    watch.assertClean();
  });

  test('views-scene-10: the rows of the Fast occlusion mode show in that mode only, and "Timing & interaction" only with adaptive edges on', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openScene(page);
    await page.evaluate(() => { window.__ui.helios.states.set('behaviors.appearance.ambientOcclusionEnabled', true); });
    await panel.getByText('Sampling & targets').click();
    await expect(panel.getByText('Intensity scale')).toBeVisible();
    await expect(panel.getByText('Intensity shift')).toBeVisible();
    await panel.getByRole('combobox', { name: 'Mode' }).selectOption({ label: 'Smooth SSAO' });
    await expect(panel.getByText('Intensity scale')).toBeHidden();
    await expect(panel.getByText('Intensity shift')).toBeHidden();
    await expect(panel.getByText('Bias')).toBeVisible();
    await page.evaluate(() => { window.__ui.helios.ambientOcclusionMode('fast'); });
    await expect(panel.getByText('Intensity scale')).toBeVisible();
    await panel.getByRole('tab', { name: 'Rendering' }).click();
    const timing = panel.locator('.helios-disclosure').filter({ hasText: 'Timing & interaction' });
    await expect(timing).toBeHidden();
    await panel.getByRole('switch', { name: 'Adaptive edges' }).click();
    await expect(timing).toBeVisible();
    await timing.locator('.helios-disclosure__summary').click();
    await expect(panel.getByText('Probe interval (ms)')).toBeVisible();
    await page.evaluate(() => { window.__ui.helios.edgeAdaptiveQualityEnabled(false); });
    await expect(timing).toBeHidden();
    watch.assertClean();
  });

  test('views-scene-11: the interface theme changes the workspace and not a background the user has set; the alpha row edits the fourth component of the colour', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openScene(page);
    await panel.getByText('Background & theme').click();
    const background = () => page.evaluate(() => Array.from(window.__ui.helios.states.get('behaviors.appearance.background')).map((value) => Math.round(value * 1000) / 1000));
    await page.evaluate(() => {
      document.querySelector('.helios-setting[key="behaviors.appearance.background"]').controlElement.commit([0.2, 0.4, 0.6, 1]);
    });
    expect(await background()).toEqual([0.2, 0.4, 0.6, 1]);
    // The alpha row writes the same key, and follows it.
    const alpha = panel.getByRole('spinbutton', { name: 'Background alpha' });
    await expect(alpha).toHaveValue('1');
    await alpha.fill('0.5');
    await alpha.press('Enter');
    expect(await background()).toEqual([0.2, 0.4, 0.6, 0.5]);
    await page.evaluate(() => { window.__ui.helios.states.set('behaviors.appearance.background', [0.2, 0.4, 0.6, 0.25]); });
    await expect(alpha).toHaveValue('0.25');
    // Another theme: the workspace changes, the background stays.
    const theme = () => page.evaluate(() => [window.__shell.theme, window.__shell.element.themeManager.resolved]);
    const before = await theme();
    const other = before[1] === 'dark' ? 'Light' : 'Dark';
    await panel.getByRole('radio', { name: other }).click();
    await expect.poll(theme).toEqual([other.toLowerCase(), other.toLowerCase()]);
    await frames(page, 3);
    expect(await background()).toEqual([0.2, 0.4, 0.6, 0.25]);
    watch.assertClean();
  });

  test('the mark of the dimension reset while the view is still switching restores the default when the switch is over', async ({ page }) => {
    const watch = watchPage(page);
    await openScene(page);
    const read = () => page.evaluate(() => {
      const { helios } = window.__ui;
      const mark = document.querySelector('.helios-mode-switch').closest('helios-setting-row').markElement;
      return [helios.mode(), helios.states.status('scene.dimension').state, mark.state];
    });
    // 3D and back: 2D is a choice now, and the mark shows it.
    await page.evaluate(async () => {
      await document.querySelector('.helios-mode-switch').commit('3d');
      await document.querySelector('.helios-mode-switch').commit('2d');
    });
    await expect.poll(read).toEqual(['2d', 'changed', 'changed']);
    // 3D again, and the reset of the mark at once (what its menu item does): the camera is still moving, and the
    // tab is drawn again when it arrives.
    await page.evaluate(() => {
      const control = document.querySelector('.helios-mode-switch');
      control.commit('3d');
      control.closest('helios-setting-row').markElement.restore();
    });
    await expect.poll(read).toEqual(['2d', 'default', 'default']);
    await frames(page, 6);
    expect(await read()).toEqual(['2d', 'default', 'default']);
    watch.assertClean();
  });

  test('the colours of the lights show no opacity, which the renderer does not read; a colour set through the field keeps its fourth component', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openScene(page, { mode: '3d' });
    // The rows of the lights are shown while shading is on; the fold holds three of the four.
    await page.evaluate(() => { window.__ui.helios.states.set('behaviors.appearance.shadedEnabled', true); });
    await panel.getByText('Material & targets').click();
    await expect(panel.locator('.helios-setting[key="behaviors.appearance.shadedSpecularColor"]')).toBeVisible();
    const lights = ['shadedLightColor', 'shadedAmbientTopColor', 'shadedAmbientBottomColor', 'shadedSpecularColor'];
    // [has a fourth component, the field hides its opacity, an opacity field is shown]
    const fields = () => page.evaluate((names) => names.map((name) => {
      const field = document.querySelector(`.helios-setting[key="behaviors.appearance.${name}"]`).controlElement;
      const opacity = [...field.querySelectorAll('*')].filter((element) => /^Opacity of /.test(element.getAttribute('aria-label') ?? element.label ?? ''));
      return [field.hasAlpha, field.hideAlpha, opacity.some((element) => element.checkVisibility())];
    }), lights);
    expect(await fields()).toEqual(lights.map(() => [true, true, false]));
    await expect(panel.getByRole('spinbutton', { name: /^Opacity of / })).toHaveCount(0);
    await page.evaluate(() => {
      document.querySelector('.helios-setting[key="behaviors.appearance.shadedLightColor"]').controlElement.commit([1, 0.5, 0.25, 1]);
    });
    expect(await state(page, 'behaviors.appearance.shadedLightColor')).toEqual([1, 0.5, 0.25, 1]);
    watch.assertClean();
  });

  test('a subclass that overrides one group changes that group; a contribution and a hidden group apply to the built-in view', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openScene(page);
    await page.evaluate(() => {
      const { lib } = window.__ui;
      const ui = window.__shell;
      class LabSceneView extends lib.HeliosSceneView {
        static tag = 'lab-scene-view';
        renderCanvasGroup(builder, context) {
          const group = super.renderCanvasGroup(builder, context);
          group.append(builder.note('Lab note'));
          return group;
        }
      }
      ui.panels.set(LabSceneView);
      ui.panels.extend('scene', { id: 'lab.grid', tab: 'canvas', after: 'canvas', render: ({ ui: builder }) => builder.group('Grid', builder.note('Grid options')) });
      ui.panels.configure('scene', { hiddenGroups: ['occlusion'], hiddenTabs: ['advanced'] });
    });
    await expect(panel.getByText('Lab note')).toBeVisible();
    await expect(panel.getByRole('tab')).toHaveText(['Scene', 'Camera']);
    expect(await page.evaluate(() => {
      const panel = window.__shell.panel('scene');
      return [panel.viewInstance.localName, [...panel.querySelectorAll('.helios-setting-group')].map((group) => group.resolvedGroupId)];
    })).toEqual(['lab-scene-view', ['canvas', 'grid', 'shading']]);
    // The default registry still has the built-in.
    expect(await page.evaluate(() => window.__ui.lib.defaultRegistry.panels.get('scene').view === window.__ui.lib.HeliosSceneView)).toBe(true);
    watch.assertClean();
  });
});
