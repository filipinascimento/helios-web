// "Keep a local recovery draft" over the engine's own sessions: docs/ui/spec/13_shell_and_documents.md, check
// shell-doc-06, with a SessionCatalog. The setting drives the engine's switch for its automatic session writes
// (`storage.setSessionAutosave`, the key `session.autosave`) through the catalogue's `automatic(on)`.
// A real Helios instance with a browser storage (IndexedDB, one database per test).
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const SIZE = 'behaviors.appearance.nodeSizeScale';

function storageNames(testInfo) {
  const tag = `${testInfo.project.name}-${testInfo.testId}-${Date.now().toString(36)}`;
  return { dbName: `helios-ui-drafts-${tag}`, workspaceId: `drafts-${tag}` };
}

// The engine with a browser storage and the controller over a SessionCatalog, which asks before leaving.
async function start(page, names) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(async ({ names, key }) => {
    await window.__ui.create({
      storage: { type: 'browser', sessions: { dbName: names.dbName } },
      workspaceId: names.workspaceId,
      warnOnUnsavedSessionChanges: false,
    });
    const { lib, helios } = window.__ui;
    const settings = new lib.HeliosStatesStore(helios.states);
    const catalog = new lib.SessionCatalog({ helios });
    const documents = new lib.DocumentController({ helios, catalog, settings, draftDelay: 60, confirmLeave: true });
    const writes = [];
    helios.storage.addEventListener('change', (event) => {
      const reason = event.detail?.reason;
      if (reason === 'session-save' || reason === 'session-state-delta-save') writes.push(event.detail.slot ?? reason);
    });
    window.__drafts = { key, settings, catalog, documents, writes };
    await documents.init();
    await documents.save();
  }, { names, key: SIZE });
}

// The state, the engine's switch, the writes since the last call, whether leaving is cancelled, and the draft slot.
const read = (page) => page.evaluate(async () => {
  const { documents, writes } = window.__drafts;
  const { helios } = window.__ui;
  const leave = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(leave);
  const draft = await helios.storage.getSession(documents.current().id, { slot: 'draft' });
  const result = {
    state: documents.state,
    autosave: helios.storage.sessionAutosave,
    writes: writes.splice(0),
    leaveCancelled: leave.defaultPrevented,
    draft: !!draft,
    dirty: helios.storage.persistenceStatus().networkData.dirty === true,
  };
  return result;
});

// Known engine issue (see tests/ui-documents-sessions.spec.js) and browser notes that are not the page's.
function expectOnlyKnownWarnings(watch) {
  const engineIssue = (text) => text.startsWith('Scheduler lifecycle listener failed ');
  const browserNote = (text) => text.startsWith('[.WebGL-');
  expect(watch.warnings.filter((text) => !engineIssue(text) && !browserNote(text))).toEqual([]);
}

test.describe('Recovery drafts over the engine sessions', () => {
  test.describe.configure({ timeout: 60000 });

  test('shell-doc-06: with drafts off an edit gives dirty and no write of the session, and leaving is confirmed; with drafts on it gives draft and nothing is asked', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    await start(page, storageNames(testInfo));
    let state = await read(page);
    expect(state).toMatchObject({ state: 'saved', autosave: true, draft: false, leaveCancelled: false });

    // Drafts off: the engine's own autosave is off too.
    await page.evaluate(() => window.__drafts.settings.set('workspace.drafts', false, { source: 'ui' }));
    expect((await read(page)).autosave).toBe(false);

    // An edit: dirty, and nothing written by the controller or by the engine, also after the engine's delays.
    await page.evaluate(() => window.__drafts.settings.set(window.__drafts.key, 2.5, { source: 'ui' }));
    state = await read(page);
    expect(state).toMatchObject({ state: 'dirty', leaveCancelled: true, dirty: true });
    await page.waitForTimeout(3000);
    state = await read(page);
    expect(state).toMatchObject({ state: 'dirty', autosave: false, writes: [], draft: false, leaveCancelled: true });

    // Drafts on again: the engine writes the pending change, and the controller's draft gives the state `draft`.
    await page.evaluate(() => window.__drafts.settings.set('workspace.drafts', true, { source: 'ui' }));
    await expect.poll(async () => (await read(page)).state, { timeout: 10000 }).toBe('draft');
    state = await read(page);
    expect(state).toMatchObject({ state: 'draft', autosave: true, draft: true, leaveCancelled: false });

    // Destroying the controller leaves the engine writing by itself.
    await page.evaluate(() => window.__drafts.documents.destroy());
    expect(await page.evaluate(() => window.__ui.helios.storage.sessionAutosave)).toBe(true);
    expectOnlyKnownWarnings(watch);
    watch.assertClean();
  });

  test('the drafts setting off at start-up turns the engine autosave off from init', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);
    await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
    await page.waitForFunction(() => window.__ui?.ready === true);
    const autosave = await page.evaluate(async ({ names }) => {
      await window.__ui.create({
        storage: { type: 'browser', sessions: { dbName: names.dbName } },
        workspaceId: names.workspaceId,
        warnOnUnsavedSessionChanges: false,
      });
      const { lib, helios } = window.__ui;
      const settings = new lib.HeliosStatesStore(helios.states);
      const documents = new lib.DocumentController({ helios, catalog: new lib.SessionCatalog({ helios }), settings, confirmLeave: false });
      settings.set('workspace.drafts', false, { source: 'ui' });
      const before = helios.storage.sessionAutosave;
      await documents.init();
      const after = helios.storage.sessionAutosave;
      documents.destroy();
      return { before, after, destroyed: helios.storage.sessionAutosave };
    }, { names });
    expect(autosave).toEqual({ before: true, after: false, destroyed: true });
    expectOnlyKnownWarnings(watch);
    watch.assertClean();
  });
});
