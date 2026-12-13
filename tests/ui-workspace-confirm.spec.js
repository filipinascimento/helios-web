// What the workspace asks before a network replaces unsynced work: docs/ui/workspace.md, "Opening a network".
// Without a document model the 0.12 question "Open Network" is asked (tests/docs-basic-network-io.spec.js); with one
// nothing is asked: the dropped network becomes a new document and the previous one is kept.
import { test, expect } from '@playwright/test';

// A network file of five nodes made in the page, dropped on the canvas.
async function dropNetwork(page, name) {
  await page.evaluate(async (fileName) => {
    const helios = window.__helios;
    const HeliosNetwork = helios.network.constructor;
    const next = await HeliosNetwork.create({ directed: false, initialNodes: 0 });
    next.addNodes(5);
    next.addEdges([[0, 1], [1, 2], [2, 3], [3, 4]]);
    const blob = await next.saveGML({ format: 'blob' });
    next.dispose?.();
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([blob], fileName, { type: 'text/plain' }));
    document.querySelector('.helios-root').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
  }, name);
}

// The same unsynced session as the test without documents: a network change that autosave has not written.
async function makeUnsynced(page) {
  await page.evaluate(() => {
    const { storage } = window.__helios;
    storage.markNetworkDirty('test-drop-confirmation');
    if (storage._sessionAutosaveTimer) clearTimeout(storage._sessionAutosaveTimer);
    storage._sessionAutosaveTimer = null;
    storage._sessionAutosaveOptions = null;
  });
}

test.describe('Opening a network over unsynced work', () => {
  test.describe.configure({ timeout: 60000 });

  test('with a document model a dropped network asks nothing, and the previous document is kept', async ({ page }) => {
    await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=600&fileDrop=1&session=1&interface=studio&workspaceId=confirm-${Date.now().toString(36)}`);
    await page.waitForFunction(() => Boolean(window.__helios?.ready && window.__heliosUI?.documents?.current?.()));
    const before = await page.evaluate(() => window.__heliosUI.documents.current().id);
    await makeUnsynced(page);
    await dropNetwork(page, 'dropped-with-documents.gml');
    await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount)).toBe(5);
    await expect(page.getByRole('dialog', { name: 'Open Network' })).toHaveCount(0);
    await expect.poll(() => page.evaluate(async () => (await window.__heliosUI.documents.list()).map((entry) => entry.id))).toContain(before);
  });

  test('with a document model a dropped network becomes the current document', async ({ page }) => {
    await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=600&fileDrop=1&session=1&interface=studio&workspaceId=confirm-${Date.now().toString(36)}`);
    await page.waitForFunction(() => Boolean(window.__helios?.ready && window.__heliosUI?.documents?.current?.()));
    const before = await page.evaluate(() => window.__heliosUI.documents.current().id);
    await dropNetwork(page, 'dropped-with-documents.gml');
    await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount)).toBe(5);
    await expect.poll(() => page.evaluate(() => ({
      current: window.__heliosUI.documents.current()?.id ?? null,
      session: window.__helios.storage.sessionId,
    }))).toEqual(expect.objectContaining({ current: expect.not.stringMatching(new RegExp(`^${before}$`)) }));
    expect(await page.evaluate(() => window.__heliosUI.documents.current().id === window.__helios.storage.sessionId)).toBe(true);
  });
});
