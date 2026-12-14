// The group "Session" of the Workspace view without a document model: docs/ui/spec/11_views_project_and_data.md,
// section 2, rule 6. The sync row of the 0.12 Data panel: the switch bound to network.persistence.autosave, the
// status line and "Sync now". The tests at the app page (`&documents=0`) with a real engine and a browser storage.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

async function openApp(page, extra = '') {
  await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=120&session=1&workspaceId=session-${Date.now().toString(36)}&interface=studio&documents=0${extra}`);
  await page.waitForFunction(() => Boolean(window.__helios?.ready && window.__heliosUI));
  await page.getByRole('button', { name: 'Workspace', exact: true }).click();
  return page.locator('helios-panel[panel-id="workspace"]');
}

// Known browser notes that are not the page's (see tests/ui-documents-sessions.spec.js).
function expectOnlyKnownWarnings(watch) {
  const known = (text) => text.startsWith('[.WebGL-') || text.startsWith('Scheduler lifecycle listener failed ');
  expect(watch.warnings.filter((text) => !known(text))).toEqual([]);
}

test.describe('Workspace view: the session without a document model', () => {
  test.describe.configure({ timeout: 60000 });

  test('the switch follows and writes network.persistence.autosave; "Sync now" syncs and the status says when', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openApp(page);
    const toggle = panel.getByRole('switch', { name: 'Auto sync network persistence', exact: true });
    await expect(toggle).toBeVisible();
    const initial = await page.evaluate(() => window.__helios.states.get('network.persistence.autosave'));
    await expect(toggle).toHaveAttribute('aria-checked', String(initial === true));
    await toggle.click();
    await expect.poll(() => page.evaluate(() => window.__helios.states.get('network.persistence.autosave'))).toBe(initial !== true);
    await toggle.click();
    await expect.poll(() => page.evaluate(() => window.__helios.states.get('network.persistence.autosave'))).toBe(initial === true);

    const status = panel.getByRole('status').filter({ hasText: /synced|Unsynced|Syncing/ }).first();
    await expect(status).toBeVisible();
    await page.evaluate(() => window.__helios.storage.markPositionsDirty('test-session-status'));
    await expect(status).toHaveText('Unsynced positions');
    const syncNow = panel.getByRole('button', { name: 'Sync now', exact: true });
    await syncNow.click();
    await expect(status).toHaveText(/^Last synced .+\.$/);
    expect(await page.evaluate(() => window.__helios.storage.persistenceStatus().networkData.positionsDirty)).toBe(false);
    expectOnlyKnownWarnings(watch);
    watch.assertClean();
  });

  test('with a document model the group is not drawn', async ({ page }) => {
    await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=120&session=1&workspaceId=session-doc-${Date.now().toString(36)}&interface=studio`);
    await page.waitForFunction(() => Boolean(window.__helios?.ready && window.__heliosUI?.documents?.current?.()));
    await page.evaluate(() => window.__heliosUI.open('workspace'));
    const panel = page.locator('helios-panel[panel-id="workspace"]');
    await expect(panel.getByRole('textbox', { name: 'Workspace name' })).toBeVisible();
    await expect(panel.getByRole('switch', { name: 'Auto sync network persistence' })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Sync now' })).toHaveCount(0);
    // Its counterpart with documents: the drafts switch, with the saved revisions.
    await panel.getByRole('tab', { name: 'History' }).click();
    await expect(panel.getByRole('switch', { name: 'Keep a local recovery draft' })).toBeVisible();
  });
});
