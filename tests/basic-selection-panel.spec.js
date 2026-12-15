import { test, expect } from '@playwright/test';

async function waitForExample(page) {
  await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=180&interface=studio&documents=0');
  await page.waitForFunction(() => {
    const diag = window.__HELIOS_DIAGNOSTICS__;
    return diag && (diag.ready || diag.error);
  }, null, { timeout: 60000 });
  const diagnostics = await page.evaluate(() => window.__HELIOS_DIAGNOSTICS__);
  expect(diagnostics.error ?? null).toBeNull();
  expect(diagnostics.ready).toBe(true);
  await page.evaluate(async () => { await window.__heliosUI.ready; });
}

async function findNodeHits(page, count = 2) {
  return page.evaluate(async (needed) => {
    const helios = window.__helios;
    await helios._ensureIndexPickingTargets?.();
    const targets = helios.indexPickingTracker?.lastTargets;
    const target = targets?.node;
    if (!target || !helios.renderer?.readPixels) return [];

    const decode = (bytes, offset = 0) => {
      const r = bytes[offset] ?? 0;
      const g = bytes[offset + 1] ?? 0;
      const b = bytes[offset + 2] ?? 0;
      const a = bytes[offset + 3] ?? 0;
      return r + (g << 8) + (b << 16) + (a << 24) - 1;
    };

    const all = await helios.renderer.readPixels(target, {
      x: 0,
      y: 0,
      width: target.width,
      height: target.height,
    });
    const bytes = all instanceof Uint8Array ? all : new Uint8Array(all);
    const found = [];
    const seen = new Set();
    for (let y = 0; y < target.height && found.length < needed; y += 1) {
      for (let x = 0; x < target.width && found.length < needed; x += 1) {
        const value = decode(bytes, (y * target.width + x) * 4);
        if (value < 0 || seen.has(value)) continue;
        seen.add(value);
        found.push({ x, y, value });
      }
    }

    const size = helios.size ?? helios.renderer?.size ?? { width: 1, height: 1, devicePixelRatio: 1 };
    const pixelRatio = size.devicePixelRatio ?? 1;
    const scale = helios._picking?.options?.resolutionScale ?? 1;
    const isWebGL = helios.renderer?.device?.type === 'webgl2';

    return found.map((entry) => ({
      index: entry.value,
      x: entry.x / (pixelRatio * scale),
      y: (isWebGL ? (target.height - 1 - entry.y) : entry.y) / (pixelRatio * scale),
    }));
  }, count);
}

async function findEdgeOnlyHit(page) {
  return page.evaluate(async () => {
    const helios = window.__helios;
    await helios._ensureIndexPickingTargets?.();
    const targets = helios.indexPickingTracker?.lastTargets;
    const nodeTarget = targets?.node;
    const edgeTarget = targets?.edge;
    if (!nodeTarget || !edgeTarget || !helios.renderer?.readPixels) return null;

    const decode = (bytes, offset = 0) => {
      const r = bytes[offset] ?? 0;
      const g = bytes[offset + 1] ?? 0;
      const b = bytes[offset + 2] ?? 0;
      const a = bytes[offset + 3] ?? 0;
      return r + (g << 8) + (b << 16) + (a << 24) - 1;
    };

    const [nodePixelsRaw, edgePixelsRaw] = await Promise.all([
      helios.renderer.readPixels(nodeTarget, {
        x: 0,
        y: 0,
        width: nodeTarget.width,
        height: nodeTarget.height,
      }),
      helios.renderer.readPixels(edgeTarget, {
        x: 0,
        y: 0,
        width: edgeTarget.width,
        height: edgeTarget.height,
      }),
    ]);

    const nodePixels = nodePixelsRaw instanceof Uint8Array ? nodePixelsRaw : new Uint8Array(nodePixelsRaw);
    const edgePixels = edgePixelsRaw instanceof Uint8Array ? edgePixelsRaw : new Uint8Array(edgePixelsRaw);

    let hit = null;
    for (let y = 0; y < edgeTarget.height && !hit; y += 1) {
      for (let x = 0; x < edgeTarget.width; x += 1) {
        const offset = (y * edgeTarget.width + x) * 4;
        const edgeValue = decode(edgePixels, offset);
        const nodeValue = decode(nodePixels, offset);
        if (edgeValue >= 0 && nodeValue < 0) {
          hit = { x, y, value: edgeValue };
          break;
        }
      }
    }
    if (!hit) return null;

    const size = helios.size ?? helios.renderer?.size ?? { width: 1, height: 1, devicePixelRatio: 1 };
    const pixelRatio = size.devicePixelRatio ?? 1;
    const scale = helios._picking?.options?.resolutionScale ?? 1;
    const isWebGL = helios.renderer?.device?.type === 'webgl2';

    return {
      index: hit.value,
      x: hit.x / (pixelRatio * scale),
      y: (isWebGL ? (edgeTarget.height - 1 - hit.y) : hit.y) / (pixelRatio * scale),
    };
  });
}

async function dispatchCanvasEvent(page, { type, x, y, shiftKey = false }) {
  await page.evaluate(({ type: eventType, x: canvasX, y: canvasY, shiftKey: useShift }) => {
    const canvas = window.__helios.layers.canvas;
    if (!canvas) throw new Error('Canvas not found');
    const rect = canvas.getBoundingClientRect();
    const clientX = rect.left + canvasX;
    const clientY = rect.top + canvasY;
    if (eventType === 'pointermove') {
      canvas.dispatchEvent(new PointerEvent('pointermove', {
        clientX,
        clientY,
        bubbles: true,
        shiftKey: useShift,
      }));
      return;
    }
    canvas.dispatchEvent(new MouseEvent(eventType, {
      clientX,
      clientY,
      bubbles: true,
      button: 0,
      shiftKey: useShift,
    }));
  }, { type, x, y, shiftKey });
}

async function countSelected(page, scope) {
  return page.evaluate((kind) => {
    const helios = window.__helios;
    const stateMask = Number(helios.constructor.STATES.SELECTED) >>> 0;
    return helios.network.withBufferAccess(() => {
      const view = kind === 'node'
        ? helios.network.getNodeAttributeBuffer('_helios_visuals_state').view
        : helios.network.getEdgeAttributeBuffer('_helios_visuals_edge_state').view;
      let count = 0;
      for (let i = 0; i < view.length; i += 1) {
        if (((Number(view[i]) >>> 0) & stateMask) !== 0) count += 1;
      }
      return count;
    });
  }, scope);
}

async function countStateBit(page, scope, stateName) {
  return page.evaluate(({ kind, maskName }) => {
    const helios = window.__helios;
    const stateMask = Number(helios.constructor.STATES[maskName]) >>> 0;
    return helios.network.withBufferAccess(() => {
      const view = kind === 'node'
        ? helios.network.getNodeAttributeBuffer('_helios_visuals_state').view
        : helios.network.getEdgeAttributeBuffer('_helios_visuals_edge_state').view;
      let count = 0;
      for (let i = 0; i < view.length; i += 1) {
        if (((Number(view[i]) >>> 0) & stateMask) !== 0) count += 1;
      }
      return count;
    });
  }, { kind: scope, maskName: stateName });
}

async function countNodePickPixels(page, nodeIndex) {
  return page.evaluate(async (targetIndex) => {
    const helios = window.__helios;
    await helios._ensureIndexPickingTargets?.();
    const target = helios.indexPickingTracker?.lastTargets?.node;
    if (!target || !helios.renderer?.readPixels) return 0;

    const decode = (bytes, offset = 0) => {
      const r = bytes[offset] ?? 0;
      const g = bytes[offset + 1] ?? 0;
      const b = bytes[offset + 2] ?? 0;
      const a = bytes[offset + 3] ?? 0;
      return r + (g << 8) + (b << 16) + (a << 24) - 1;
    };

    const raw = await helios.renderer.readPixels(target, {
      x: 0,
      y: 0,
      width: target.width,
      height: target.height,
    });
    const pixels = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    let count = 0;
    for (let offset = 0; offset < pixels.length; offset += 4) {
      if (decode(pixels, offset) === targetIndex) count += 1;
    }
    return count;
  }, nodeIndex);
}

// The Inspect & select panel at a tab: `inspect`, `select`, `filter` or `states`.
async function openInspect(page, tab) {
  await page.evaluate((id) => window.__heliosUI.open('inspect', { tab: id }), tab);
  const panel = page.locator('[panel-id="inspect"]').first();
  await expect(panel.getByRole('tab', { selected: true })).toHaveText({ inspect: 'Inspector', select: 'Selection', filter: 'Filters', states: 'Interaction styles' }[tab]);
  return panel;
}

// A disclosure of the panel, by the title on the button of its line.
function disclosureFor(panel, title) {
  return panel.locator('.helios-disclosure').filter({ has: panel.page().locator('.helios-disclosure__summary', { hasText: title }) }).first();
}

// A fold of the panel, by its title: the <details> that holds the content of the disclosure.
function foldFor(panel, title) {
  return disclosureFor(panel, title).locator(':scope > details');
}

async function ensureSectionExpanded(panel, title) {
  const fold = foldFor(panel, title);
  if (!(await fold.evaluate((details) => details.open))) {
    await disclosureFor(panel, title).locator(':scope > .helios-disclosure__line > .helios-disclosure__summary').click();
  }
  await expect(fold).toHaveAttribute('open', '');
}

// The count of the Selection tab: the 0.12 panel showed it beside its interaction settings.
async function expectStatus(page, text, returnTo = 'states') {
  const panel = await openInspect(page, 'select');
  await expect(panel.getByRole('status')).toHaveText(text);
  if (returnTo) await openInspect(page, returnTo);
}

test.describe('main app selection panel', () => {
  test('selection panel binds to SelectionBehavior instead of owning selection logic', async ({ page }) => {
    test.skip(true, 'Checks the 0.12 panel object window.__heliosSelectionPanel, which the new interface does not create; the binding of the new view to the behaviors is checked by ui-views-inspect.spec.js ("the Interaction styles rows are bound to the engine\'s keys and follow them").');
    await waitForExample(page);

    await expect.poll(async () => page.evaluate(() => ({
      sameInstance: window.__heliosSelectionPanel?.selectionBehavior === window.__helios?.behavior?.selection,
      sameHoverInstance: window.__heliosSelectionPanel?.hoverBehavior === window.__helios?.behavior?.hover,
      sameLabelsInstance: window.__heliosSelectionPanel?.labelsBehavior === window.__helios?.behavior?.labels,
      exposedSelectionState: window.__heliosSelectionPanel?.selectionBehavior?.state === window.__heliosSelectionPanel?.selectionState,
      exposedHoverState: window.__heliosSelectionPanel?.hoverBehavior?.state === window.__heliosSelectionPanel?.hoverState,
    }))).toEqual({
      sameInstance: true,
      sameHoverInstance: true,
      sameLabelsInstance: true,
      exposedSelectionState: true,
      exposedHoverState: true,
    });
  });

  test('specializes node picking down to click-only when all node-hover features are disabled', async ({ page }) => {
    await waitForExample(page);

    const panel = await openInspect(page, 'states');
    await expect(panel).toBeVisible();
    await ensureSectionExpanded(panel, 'Connected edges');
    await ensureSectionExpanded(panel, 'Hover labels & draw order');

    const nodeHoverToggle = panel.getByRole('switch', { name: 'Hover nodes', exact: true });
    const hoverLabelToggle = panel.getByRole('switch', { name: 'Hover label', exact: true });
    const hoverConnectedEdgesToggle = panel.getByRole('switch', { name: 'On hover', exact: true });

    await nodeHoverToggle.click();
    await hoverLabelToggle.click();
    await hoverConnectedEdgesToggle.click();

    await expect.poll(async () => page.evaluate(() => ({
      nodeClick: window.__helios?.behavior?.selection?.state?.nodeClick ?? null,
      nodeHover: window.__helios?.behavior?.hover?.state?.nodeHover ?? null,
      hoverLabel: window.__helios?.behavior?.hover?.state?.hoverLabel ?? null,
      hoverConnectedEdges: window.__helios?.behavior?.hover?.state?.hoverConnectedEdges ?? null,
      nodeHoverEnabled: window.__helios?._picking?.node?.hoverEnabled ?? null,
    }))).toEqual({
      nodeClick: true,
      nodeHover: false,
      hoverLabel: false,
      hoverConnectedEdges: false,
      nodeHoverEnabled: false,
    });
    await expectStatus(page, '0 nodes · 0 edges');

    const [nodeHit] = await findNodeHits(page, 1);
    expect(nodeHit).toBeTruthy();

    await dispatchCanvasEvent(page, { type: 'pointermove', x: nodeHit.x, y: nodeHit.y });

    await expect.poll(async () => page.evaluate(() => ({
      hoveredNode: window.__helios?.behavior?.hover?.state?.hoveredNode ?? -1,
      pickingHoverKind: window.__helios?._picking?.hover?.kind ?? null,
      pickingHoverIndex: window.__helios?._picking?.hover?.index ?? -1,
    }))).toEqual({
      hoveredNode: -1,
      pickingHoverKind: null,
      pickingHoverIndex: -1,
    });
    await expectStatus(page, '0 nodes · 0 edges');
  });

  test('ships the expected selection defaults and distinct state styles', async ({ page }) => {
    await waitForExample(page);

    // The folds start closed: those of the Selection tab, then those of the Interaction styles tab.
    let panel = await openInspect(page, 'select');
    await expect(panel.getByRole('switch', { name: 'Replace on change' })).toBeVisible();
    await expect(foldFor(panel, 'Saved selections')).not.toHaveAttribute('open', '');
    panel = await openInspect(page, 'states');
    await expect(panel).toBeVisible();
    await expect(foldFor(panel, 'Color & visibility')).not.toHaveAttribute('open', '');
    await expect(foldFor(panel, 'Connected edges')).not.toHaveAttribute('open', '');
    await expect(foldFor(panel, 'Hover labels & draw order')).not.toHaveAttribute('open', '');

    await expect.poll(async () => page.evaluate(() => ({
      hoverLabel: window.__helios?.behavior?.hover?.state?.hoverLabel ?? null,
      hoverLabelSource: window.__helios?.behavior?.hover?.state?.hoverLabelSource ?? null,
      nodeClick: window.__helios?.behavior?.selection?.state?.nodeClick ?? null,
      nodeHover: window.__helios?.behavior?.hover?.state?.nodeHover ?? null,
      edgeClick: window.__helios?.behavior?.selection?.state?.edgeClick ?? null,
      edgeHover: window.__helios?.behavior?.hover?.state?.edgeHover ?? null,
      hoverConnectedEdges: window.__helios?.behavior?.hover?.state?.hoverConnectedEdges ?? null,
      highlightConnectedEdges: window.__helios?.behavior?.hover?.state?.highlightConnectedEdges ?? null,
      hoverAffectsOtherElements: window.__helios?.behavior?.hover?.state?.hoverAffectsOtherElements ?? null,
      selectedConnectedEdges: window.__helios?.behavior?.selection?.state?.selectedConnectedEdges ?? null,
      labelsMode: window.__helios.labels?.()?.mode ?? null,
      maxVisible: window.__helios.labels?.()?.maxVisible ?? null,
      otherSelectedNodeTone: window.__helios?.behavior?.selection?.state?.otherSelectedNodeTone ?? null,
      otherSelectedEdgeTone: window.__helios?.behavior?.selection?.state?.otherSelectedEdgeTone ?? null,
      otherSelectedNodeStyle: window.__helios?.behavior?.selection?.state?.otherSelectedNodeStyle ?? null,
      otherSelectedEdgeStyle: window.__helios?.behavior?.selection?.state?.otherSelectedEdgeStyle ?? null,
      otherHighlightNodeTone: window.__helios?.behavior?.hover?.state?.otherHighlightNodeTone ?? null,
      otherHighlightEdgeTone: window.__helios?.behavior?.hover?.state?.otherHighlightEdgeTone ?? null,
      otherHighlightNodeStyle: window.__helios?.behavior?.hover?.state?.otherHighlightNodeStyle ?? null,
      otherHighlightEdgeStyle: window.__helios?.behavior?.hover?.state?.otherHighlightEdgeStyle ?? null,
      nodeNoStateEnabled: window.__helios.renderer?.graphLayer?.nodeNoStateStyleEnabled ?? null,
      edgeNoStateEnabled: window.__helios.renderer?.graphLayer?.edgeNoStateStyleEnabled ?? null,
      propagateHoveredNodeToEdges: window.__helios.renderer?.graphLayer?.propagateHoveredNodeToEdges ?? null,
      propagateSelectedNodesToEdges: window.__helios.renderer?.graphLayer?.propagateSelectedNodesToEdges ?? null,
    }))).toEqual({
      hoverLabel: true,
      hoverLabelSource: 'auto',
      nodeClick: true,
      nodeHover: true,
      edgeClick: false,
      edgeHover: false,
      hoverConnectedEdges: true,
      highlightConnectedEdges: false,
      hoverAffectsOtherElements: false,
      selectedConnectedEdges: true,
      labelsMode: 'selected-only',
      maxVisible: 120,
      otherSelectedNodeTone: { enabled: true, amount: 0.4 },
      otherSelectedEdgeTone: { enabled: true, amount: 0.4 },
      otherSelectedNodeStyle: {
        sizeMul: 0.75,
        opacityMul: 1,
        outlineMul: 0.75,
        discard: false,
        forceMaxAlpha: false,
        colorMul: [1, 1, 1, 1],
        colorAdd: [0, 0, 0, 0],
      },
      otherSelectedEdgeStyle: {
        widthMul: 0.85,
        opacityMul: 0.85,
        discard: false,
        forceMaxAlpha: false,
        colorMul: [1, 1, 1, 1],
        colorAdd: [0, 0, 0, 0],
      },
      otherHighlightNodeTone: { enabled: true, amount: 0.15 },
      otherHighlightEdgeTone: { enabled: true, amount: 0.15 },
      otherHighlightNodeStyle: {
        sizeMul: 0.9,
        opacityMul: 1,
        outlineMul: 0.9,
        discard: false,
        forceMaxAlpha: false,
        colorMul: [1, 1, 1, 1],
        colorAdd: [0, 0, 0, 0],
      },
      otherHighlightEdgeStyle: {
        widthMul: 0.9,
        opacityMul: 0.9,
        discard: false,
        forceMaxAlpha: false,
        colorMul: [1, 1, 1, 1],
        colorAdd: [0, 0, 0, 0],
      },
      nodeNoStateEnabled: false,
      edgeNoStateEnabled: false,
      propagateHoveredNodeToEdges: true,
      propagateSelectedNodesToEdges: true,
    });
    await expectStatus(page, '0 nodes · 0 edges');

    const styles = await page.evaluate(() => ({
      selectedNode: window.__helios.nodeStateStyle?.('SELECTED'),
      highlightedNode: window.__helios.nodeStateStyle?.('HIGHLIGHTED'),
      selectedEdge: window.__helios.edgeStateStyle?.('SELECTED'),
      highlightedEdge: window.__helios.edgeStateStyle?.('HIGHLIGHTED'),
    }));
    expect(styles.selectedNode.forceMaxAlpha).toBe(true);
    expect(styles.highlightedNode.forceMaxAlpha).toBe(false);
    expect(styles.selectedEdge.forceMaxAlpha).toBe(true);
    expect(styles.highlightedEdge.forceMaxAlpha).toBe(false);
    expect(styles.selectedNode.sizeMul).toBeGreaterThan(styles.highlightedNode.sizeMul);
    expect(styles.selectedNode.outlineMul).toBeGreaterThan(styles.highlightedNode.outlineMul);
    expect(styles.selectedEdge.widthMul).toBeGreaterThan(styles.highlightedEdge.widthMul);
    expect(styles.selectedNode.sizeMul).toBeCloseTo(1.2, 3);
    expect(styles.selectedNode.outlineMul).toBeCloseTo(2, 3);
    expect(styles.highlightedNode.sizeMul).toBeCloseTo(1.1, 3);
    expect(styles.highlightedNode.outlineMul).toBeCloseTo(1.25, 3);
    expect(styles.selectedEdge.widthMul).toBeCloseTo(1.5, 1);
    expect(styles.highlightedEdge.opacityMul).toBeCloseTo(50, 3);
    expect(styles.highlightedEdge.widthMul).toBeCloseTo(1.25, 1);

    // The Emphasis editor at "Selected" and "Nodes", then "Edges".
    await panel.getByRole('combobox', { name: 'State', exact: true }).selectOption({ label: 'Selected' });
    await panel.getByRole('radio', { name: 'Nodes', exact: true }).click();
    await ensureSectionExpanded(panel, 'Connected edges');

    const selectedSizeInput = panel.getByRole('spinbutton', { name: 'Size', exact: true });
    await selectedSizeInput.fill('2.1');
    await selectedSizeInput.press('Enter');

    await expect.poll(async () => page.evaluate(() => window.__helios.nodeStateStyle?.('SELECTED')?.sizeMul ?? null)).toBeCloseTo(2.1, 1);

    await panel.getByRole('radio', { name: 'Edges', exact: true }).click();
    const selectedEdgeOpacityInput = panel.getByRole('spinbutton', { name: 'Opacity gain', exact: true });
    const selectedEdgeOpacitySlider = panel.getByRole('slider', { name: 'Opacity gain slider', exact: true });
    await expect(selectedEdgeOpacityInput).toBeVisible();
    await expect(selectedEdgeOpacityInput).not.toHaveAttribute('max', /.+/);
    // The slider's end: 0.12 suggested 0 to 5; the new editor's slider is 0 to 3 (11, section 4, Emphasis, "Opacity gain").
    await expect(selectedEdgeOpacitySlider).toHaveAttribute('aria-valuemax', '3');
    await selectedEdgeOpacityInput.fill('1000');
    await selectedEdgeOpacityInput.press('Enter');

    await expect.poll(async () => page.evaluate(() => window.__helios.edgeStateStyle?.('SELECTED')?.opacityMul ?? null)).toBe(1000);

    const nodeHitsRaw = await findNodeHits(page, 12);
    expect(nodeHitsRaw.length).toBeGreaterThanOrEqual(2);
    let nodeHits = nodeHitsRaw.slice(0, 2);
    for (let i = 0; i < nodeHitsRaw.length; i += 1) {
      for (let j = i + 1; j < nodeHitsRaw.length; j += 1) {
        const dx = nodeHitsRaw[i].x - nodeHitsRaw[j].x;
        const dy = nodeHitsRaw[i].y - nodeHitsRaw[j].y;
        if (Math.hypot(dx, dy) >= 32) {
          nodeHits = [nodeHitsRaw[i], nodeHitsRaw[j]];
          i = nodeHitsRaw.length;
          break;
        }
      }
    }
    const pickPixelsBefore = await countNodePickPixels(page, nodeHits[0].index);

    await dispatchCanvasEvent(page, { type: 'click', x: nodeHits[0].x, y: nodeHits[0].y });
    await expect.poll(async () => countSelected(page, 'node')).toBe(1);
    await expect.poll(async () => page.evaluate(() => window.__helios.renderer?.graphLayer?.nodeNoStateStyleEnabled ?? null)).toBe(true);
    await expect.poll(async () => countNodePickPixels(page, nodeHits[0].index)).toBeGreaterThan(pickPixelsBefore);

    const secondNodeHits = await findNodeHits(page, 16);
    const secondNode = secondNodeHits.find((entry) => entry.index !== nodeHits[0].index) ?? nodeHits[1];
    await dispatchCanvasEvent(page, { type: 'click', x: secondNode.x, y: secondNode.y, shiftKey: true });
    await expect.poll(async () => countSelected(page, 'node')).toBe(2);
    // Selection changes the picking footprint and the overlap order.
    const firstSelectedHit = (await findNodeHits(page, 180)).find(hit => hit.index === nodeHits[0].index);
    expect(firstSelectedHit).toBeDefined();
    await dispatchCanvasEvent(page, { type: 'pointermove', x: firstSelectedHit.x, y: firstSelectedHit.y });
    await expect.poll(async () => page.evaluate(() => window.__helios?.behavior?.hover?.state?.hoveredNode ?? -1)).toBe(nodeHits[0].index);

    await expect.poll(async () => page.evaluate(() => {
      const config = window.__helios.labels?.() ?? null;
      return {
        mode: config?.mode ?? null,
        hoverLabel: window.__helios?.behavior?.hover?.getPublicState?.()?.hoverLabel ?? false,
        maxVisible: config?.maxVisible ?? null,
      };
    })).toEqual({
      mode: 'selected-only',
      hoverLabel: true,
      maxVisible: 120,
    });

    const edgeClickToggle = panel.getByRole('switch', { name: 'Select edges on click', exact: true });
    const edgeHoverToggle = panel.getByRole('switch', { name: 'Hover edges', exact: true });
    await edgeClickToggle.click();
    await edgeHoverToggle.click();

    await expect.poll(async () => page.evaluate(() => ({
      edgeClick: window.__helios?.behavior?.selection?.state?.edgeClick ?? false,
      edgeHover: window.__helios?.behavior?.hover?.state?.edgeHover ?? false,
      edgePicking: window.__helios?._picking?.edge?.enabled ?? false,
    }))).toEqual({
      edgeClick: true,
      edgeHover: true,
      edgePicking: true,
    });

    const edgeHit = await findEdgeOnlyHit(page);
    expect(edgeHit).toBeTruthy();

    await dispatchCanvasEvent(page, { type: 'pointermove', x: edgeHit.x, y: edgeHit.y });
    await expect.poll(async () => page.evaluate(() => window.__helios?.behavior?.hover?.state?.hoveredEdge ?? -1)).toBe(edgeHit.index);

    await dispatchCanvasEvent(page, { type: 'click', x: edgeHit.x, y: edgeHit.y });
    await expect.poll(async () => countSelected(page, 'edge')).toBe(1);
  });

  test('supports selection actions with reusable selector rules and neighbor expansion', async ({ page }) => {
    await waitForExample(page);

    const panel = await openInspect(page, 'select');
    await expect(panel).toBeVisible();
    const replace = panel.getByRole('button', { name: 'Replace', exact: true });

    // As in 0.12, a rule is added from a list; it starts with none.
    await expect(panel.getByText('No rules.', { exact: true })).toBeVisible();
    const addSelector = panel.getByRole('combobox', { name: 'Add rule…', exact: true });
    await addSelector.selectOption('label');

    const stringOperator = panel.getByRole('combobox', { name: 'Match', exact: true });
    await stringOperator.selectOption({ label: 'Starts with' });
    await panel.getByRole('textbox', { name: 'Text', exact: true }).fill('node-1');
    await panel.getByRole('textbox', { name: 'Text', exact: true }).press('Enter');
    await expect(replace).toHaveAttribute('aria-disabled', 'false');
    await replace.click();

    await expect.poll(async () => countSelected(page, 'node')).toBeGreaterThan(0);
    const selectedAfterReplace = await countSelected(page, 'node');

    await panel.getByRole('button', { name: 'Center', exact: true }).click();

    await panel.getByRole('button', { name: 'Expand neighbors', exact: true }).click();
    await expect.poll(async () => countSelected(page, 'node')).toBeGreaterThanOrEqual(selectedAfterReplace);

    await panel.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect.poll(async () => countSelected(page, 'node')).toBe(0);
  });

  test('saves and restores selections through boolean attributes', async ({ page }) => {
    await waitForExample(page);

    const panel = await openInspect(page, 'select');
    await expect(panel).toBeVisible();

    const [nodeHit] = await findNodeHits(page, 1);
    expect(nodeHit).toBeTruthy();

    await dispatchCanvasEvent(page, { type: 'click', x: nodeHit.x, y: nodeHit.y });
    await expect.poll(async () => countSelected(page, 'node')).toBe(1);

    await ensureSectionExpanded(panel, 'Saved selections');
    const name = panel.getByRole('textbox', { name: 'Attribute name', exact: true });
    await name.fill('saved_selection');
    await name.press('Enter');
    await panel.getByRole('button', { name: 'Save selection' }).click();

    await expect.poll(async () => page.evaluate(() => ({
      savedSelectionAttribute: window.__helios?.behavior?.selection?.state?.savedSelectionAttribute ?? '',
      nodeAttributeDefined: Boolean(window.__helios.network.getNodeAttributeInfo?.('saved_selection')),
      edgeAttributeDefined: Boolean(window.__helios.network.getEdgeAttributeInfo?.('saved_selection')),
    }))).toEqual({
      savedSelectionAttribute: 'saved_selection',
      nodeAttributeDefined: true,
      edgeAttributeDefined: true,
    });

    await panel.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect.poll(async () => countSelected(page, 'node')).toBe(0);
    await expect.poll(async () => page.evaluate(() => window.__helios?.behavior?.selection?.state?.savedSelectionAttribute ?? '')).toBe('__current_selection__');

    await panel.getByRole('combobox', { name: 'Recall', exact: true }).selectOption('saved_selection');
    await expect.poll(async () => countSelected(page, 'node')).toBe(1);
    await expect.poll(async () => page.evaluate(() => {
      return window.__helios.network.withBufferAccess(() => {
        const ids = window.__helios.network.nodeIndices ?? [];
        const view = window.__helios.network.getNodeAttributeBuffer('saved_selection').view;
        let count = 0;
        for (let index = 0; index < ids.length; index += 1) {
          if (view[ids[index]]) count += 1;
        }
        return count;
      }, { nodeIndices: true });
    })).toBe(1);
  });

  test('keeps selection color automatic after a size edit and honors a manual tint', async ({ page }) => {
    await waitForExample(page);
    const panel = await openInspect(page, 'states');
    await panel.getByRole('combobox', { name: 'State', exact: true }).selectOption({ label: 'Selected' });
    await panel.getByRole('radio', { name: 'Nodes', exact: true }).click();
    await ensureSectionExpanded(panel, 'Color & visibility');
    const size = panel.getByRole('spinbutton', { name: 'Size', exact: true });
    // The 0.12 "tint" was the added colour, colorAdd: Blend in the new editor.
    const tint = panel.locator('[data-field="blend"] input[type="color"]');
    await page.evaluate(() => window.__helios.background('#fff'));
    await expect(tint).toHaveValue('#000000');
    await size.fill('2.5');
    await size.press('Enter');
    await page.evaluate(() => window.__helios.background('#222'));
    await expect(tint).not.toHaveValue('#000000');
    await expect(size).toHaveValue('2.5');
    await tint.fill('#994422');
    await tint.dispatchEvent('input');
    await page.evaluate(() => window.__helios.background('#fff'));
    await expect(tint).toHaveValue('#994422');
    const style = await page.evaluate(() => window.__helios.nodeStateStyle('SELECTED'));
    expect(style.colorAdd[0]).toBeCloseTo(0.6);
    expect(style.sizeMul).toBe(2.5);
  });

  test('refreshes other-elements auto color when the background changes', async ({ page }) => {
    await waitForExample(page);

    const [nodeHit] = await findNodeHits(page, 1);
    expect(nodeHit).toBeTruthy();

    await dispatchCanvasEvent(page, { type: 'click', x: nodeHit.x, y: nodeHit.y });
    await expect.poll(async () => countSelected(page, 'node')).toBe(1);

    await page.evaluate(() => {
      window.__helios.background([1, 1, 1, 1]);
    });

    await expect.poll(async () => page.evaluate(() => window.__helios.nodeNoStateStyle?.()?.colorAdd?.[0] ?? 0)).toBeGreaterThan(0);
    const before = await page.evaluate(() => window.__helios.nodeNoStateStyle?.() ?? null);
    expect(before).toBeTruthy();
    expect(before.colorAdd?.[0] ?? 0).toBeGreaterThan(0);

    await page.evaluate(() => {
      window.__helios.background([0.08, 0.1, 0.12, 1]);
    });

    await expect.poll(async () => page.evaluate(() => window.__helios.nodeNoStateStyle?.() ?? null)).toMatchObject({
      colorAdd: [0, 0, 0, 0],
    });

    const after = await page.evaluate(() => window.__helios.nodeNoStateStyle?.() ?? null);
    expect(after.colorMul?.[0] ?? 1).toBeLessThan(1);
    expect(after.colorMul?.[1] ?? 1).toBeLessThan(1);
    expect(after.colorMul?.[2] ?? 1).toBeLessThan(1);
  });

  test('gates normal-state styling and keeps connected-edge propagation shader-only', async ({ page }) => {
    await waitForExample(page);

    const panel = await openInspect(page, 'states');
    await expect(panel).toBeVisible();
    await ensureSectionExpanded(panel, 'Connected edges');
    await ensureSectionExpanded(panel, 'Hover labels & draw order');

    const nodeHits = await findNodeHits(page, 1);
    expect(nodeHits.length).toBe(1);

    const highlightedEdgesBefore = await countStateBit(page, 'edge', 'HIGHLIGHTED');
    await dispatchCanvasEvent(page, { type: 'pointermove', x: nodeHits[0].x, y: nodeHits[0].y });
    await expect.poll(async () => page.evaluate(() => ({
      hoveredNode: window.__helios?.behavior?.hover?.state?.hoveredNode ?? -1,
      propagateHoveredNodeToEdges: window.__helios.renderer?.graphLayer?.propagateHoveredNodeToEdges ?? null,
      propagateSelectedNodesToEdges: window.__helios.renderer?.graphLayer?.propagateSelectedNodesToEdges ?? null,
      nodeNoStateEnabled: window.__helios.renderer?.graphLayer?.nodeNoStateStyleEnabled ?? null,
      edgeNoStateEnabled: window.__helios.renderer?.graphLayer?.edgeNoStateStyleEnabled ?? null,
      highlightedEdges: window.__helios.network.withBufferAccess(() => {
        const view = window.__helios.network.getEdgeAttributeBuffer('_helios_visuals_edge_state').view;
        const mask = Number(window.__helios.constructor.STATES.HIGHLIGHTED) >>> 0;
        let count = 0;
        for (let i = 0; i < view.length; i += 1) {
          if (((Number(view[i]) >>> 0) & mask) !== 0) count += 1;
        }
        return count;
      }),
    }))).toEqual({
      hoveredNode: nodeHits[0].index,
      propagateHoveredNodeToEdges: true,
      propagateSelectedNodesToEdges: true,
      nodeNoStateEnabled: false,
      edgeNoStateEnabled: false,
      highlightedEdges: highlightedEdgesBefore,
    });

    const hoverAffectsOtherElementsToggle = panel.getByRole('switch', { name: 'Dim others on hover', exact: true });
    await hoverAffectsOtherElementsToggle.click();
    await expect.poll(async () => page.evaluate(() => ({
      hoverAffectsOtherElements: window.__helios?.behavior?.hover?.state?.hoverAffectsOtherElements ?? null,
      nodeNoStateEnabled: window.__helios.renderer?.graphLayer?.nodeNoStateStyleEnabled ?? null,
      edgeNoStateEnabled: window.__helios.renderer?.graphLayer?.edgeNoStateStyleEnabled ?? null,
    }))).toEqual({
      hoverAffectsOtherElements: true,
      nodeNoStateEnabled: true,
      edgeNoStateEnabled: true,
    });

    const hoverConnectedEdgesToggle = panel.getByRole('switch', { name: 'On hover', exact: true });
    await hoverConnectedEdgesToggle.click();

    await expect.poll(async () => page.evaluate(() => ({
      propagateHoveredNodeToEdges: window.__helios.renderer?.graphLayer?.propagateHoveredNodeToEdges ?? null,
      highlightedEdges: window.__helios.network.withBufferAccess(() => {
        const view = window.__helios.network.getEdgeAttributeBuffer('_helios_visuals_edge_state').view;
        const mask = Number(window.__helios.constructor.STATES.HIGHLIGHTED) >>> 0;
        let count = 0;
        for (let i = 0; i < view.length; i += 1) {
          if (((Number(view[i]) >>> 0) & mask) !== 0) count += 1;
        }
        return count;
      }),
    }))).toEqual({
      propagateHoveredNodeToEdges: false,
      highlightedEdges: highlightedEdgesBefore,
    });

    const highlightConnectedEdgesToggle = panel.getByRole('switch', { name: 'On highlight', exact: true });
    await highlightConnectedEdgesToggle.click();
    await expect.poll(async () => page.evaluate(() => ({
      highlightConnectedEdges: window.__helios.highlightConnectedEdges?.() ?? null,
      hoverStateHighlightConnectedEdges: window.__helios?.behavior?.hover?.state?.highlightConnectedEdges ?? null,
    }))).toEqual({
      highlightConnectedEdges: true,
      hoverStateHighlightConnectedEdges: true,
    });

    const selectedConnectedEdgesToggle = panel.getByRole('switch', { name: 'On selection', exact: true });
    await dispatchCanvasEvent(page, { type: 'click', x: nodeHits[0].x, y: nodeHits[0].y });
    await expect.poll(async () => page.evaluate(() => window.__helios.renderer?.graphLayer?.propagateSelectedNodesToEdges ?? null)).toBe(true);
    await selectedConnectedEdgesToggle.click();
    await expect.poll(async () => page.evaluate(() => window.__helios.renderer?.graphLayer?.propagateSelectedNodesToEdges ?? null)).toBe(false);
    await dispatchCanvasEvent(page, { type: 'click', x: 0, y: 0 });

    await dispatchCanvasEvent(page, { type: 'pointermove', x: 0, y: 0 });
    await expect.poll(async () => page.evaluate(() => ({
      hoveredNode: window.__helios?.behavior?.hover?.state?.hoveredNode ?? -1,
      nodeNoStateEnabled: window.__helios.renderer?.graphLayer?.nodeNoStateStyleEnabled ?? null,
      edgeNoStateEnabled: window.__helios.renderer?.graphLayer?.edgeNoStateStyleEnabled ?? null,
    }))).toEqual({
      hoveredNode: -1,
      nodeNoStateEnabled: false,
      edgeNoStateEnabled: false,
    });

    const edgeClickToggle = panel.getByRole('switch', { name: 'Select edges on click', exact: true });
    const edgeHoverToggle = panel.getByRole('switch', { name: 'Hover edges', exact: true });
    await edgeClickToggle.click();
    await edgeHoverToggle.click();

    const edgeHit = await findEdgeOnlyHit(page);
    expect(edgeHit).toBeTruthy();
    await dispatchCanvasEvent(page, { type: 'pointermove', x: edgeHit.x, y: edgeHit.y });
    await dispatchCanvasEvent(page, { type: 'click', x: edgeHit.x, y: edgeHit.y });

    await expect.poll(async () => countSelected(page, 'edge')).toBe(1);
    await expect.poll(async () => page.evaluate(() => ({
      nodeNoStateEnabled: window.__helios.renderer?.graphLayer?.nodeNoStateStyleEnabled ?? null,
      edgeNoStateEnabled: window.__helios.renderer?.graphLayer?.edgeNoStateStyleEnabled ?? null,
    }))).toEqual({
      nodeNoStateEnabled: true,
      edgeNoStateEnabled: true,
    });
  });
});
