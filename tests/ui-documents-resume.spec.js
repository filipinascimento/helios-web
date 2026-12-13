// Resuming the work of an earlier visit: docs/ui/spec/13_shell_and_documents.md, section 4 ("Resuming", check
// shell-start-06). The engine has a session of its own at start, as a page that always shows one data set has, so
// the network of the host is shown and the earlier session is offered by a notice that stays.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const SIZE = 'behaviors.appearance.nodeSizeScale';

// One database and one workspace per test, so that runs never see each other's sessions.
function storageNames(testInfo) {
  const tag = `${testInfo.project.name}-${testInfo.testId}-${Date.now().toString(36)}`;
  return { dbName: `helios-ui-resume-${tag}`, workspaceId: `resume-${tag}` };
}

// A visit: the engine with a browser storage and a session of its own, and the interface with the sessions as
// documents. Returns what the page shows once the interface is ready.
async function visit(page, names) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  return page.evaluate(async ({ names, key }) => {
    await window.__ui.create({
      storage: { type: 'browser', sessions: { dbName: names.dbName } },
      workspaceId: names.workspaceId,
      session: { autosave: true },
      warnOnUnsavedSessionChanges: false,
    }, { width: 1100, height: 700 });
    const { lib, helios } = window.__ui;
    const ui = new lib.HeliosUI({ helios, preset: 'studio', documents: { draftDelay: 60, confirmLeave: false } });
    window.__host = { ui, key };
    await ui.ready;
    const prompt = await helios.storage.getResumePrompt();
    return {
      id: ui.documents.current()?.id ?? null,
      session: helios.storage.sessionId ?? null,
      offered: prompt?.sessions?.map((entry) => entry.id) ?? [],
      size: ui.settings.get(key),
    };
  }, { names, key: SIZE });
}

const current = (page) => page.evaluate(() => {
  const { ui, key } = window.__host;
  return { id: ui.documents.current()?.id ?? null, size: ui.settings.get(key) };
});

const leave = (page) => page.evaluate(() => window.__host.ui.destroy());

// As in ui-documents-sessions.spec.js: one warning is the engine's (LabelTransitionManager.rebaseTime, on a network
// that is replaced), and one note is the browser's (the GPU driver's).
function expectOnlyKnownWarnings(watch) {
  const engineIssue = (text) => text.startsWith('Scheduler lifecycle listener failed ');
  const browserNote = (text) => text.startsWith('[.WebGL-');
  expect(watch.warnings.filter((text) => !engineIssue(text) && !browserNote(text))).toEqual([]);
}

test.describe('resuming the work of an earlier visit', () => {
  test.describe.configure({ timeout: 90000 });

  test('shell-start-06: one unfinished session is offered with "Resume"; pressing it shows the session', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);

    // The first visit: nothing to resume; an edit is saved.
    const first = await visit(page, names);
    expect(first.id).toBeTruthy();
    expect(first.offered).toEqual([]);
    await expect(page.locator('helios-notice')).toHaveCount(0);
    await page.evaluate(async () => {
      const { ui, key } = window.__host;
      ui.settings.set(key, 2.5);
      await ui.documents.save();
    });
    await leave(page);

    // The second visit: the network of the page is shown, as a document of its own, and the notice offers the first.
    const second = await visit(page, names);
    expect(second.id).not.toBe(first.id);
    expect(second.offered).toEqual([first.id]);
    expect(second.size).not.toBe(2.5);
    const notice = page.locator('helios-notice');
    await expect(notice).toHaveCount(1);
    await expect(notice).toContainText(/^Resume (the previous session|previous session from .+)\?/);
    // It stays: nothing closes it but an answer.
    expect(await notice.evaluate((element) => element.duration)).toBe(0);
    await notice.getByRole('button', { name: 'Resume', exact: true }).click();
    await expect.poll(async () => (await current(page)).id).toBe(first.id);
    expect((await current(page)).size).toBe(2.5);
    await expect(notice).toHaveCount(0);
    await leave(page);
    watch.assertClean();
    expectOnlyKnownWarnings(watch);
  });

  test('shell-start-06: an edit is an answer, and with several sessions "Choose…" opens the list of workspaces', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);

    const first = await visit(page, names);
    await page.evaluate(async () => {
      const { ui, key } = window.__host;
      ui.settings.set(key, 2.5);
      await ui.documents.save();
    });
    await leave(page);

    // An edit made before the notice is answered dismisses it; the edit is saved, so two sessions are left unfinished.
    const second = await visit(page, names);
    expect(second.offered).toEqual([first.id]);
    const notice = page.locator('helios-notice');
    await expect(notice).toHaveCount(1);
    // What the page writes at its start is not the person's answer: a host that styles its network once the
    // interface is ready leaves the offer standing, changed or not.
    await page.evaluate(() => {
      const { ui, key } = window.__host;
      ui.settings.set(key, 1.5);
    });
    await expect.poll(() => page.evaluate(() => window.__host.ui.documents.state)).toBe('dirty');
    await expect(notice).toHaveCount(1);
    // An edit after a press or a key in the page is. The key alone edits nothing.
    await page.keyboard.press('Shift');
    await expect(notice).toHaveCount(1);
    await page.evaluate(() => {
      const { ui, key } = window.__host;
      ui.settings.set(key, 1.75);
    });
    await expect(notice).toHaveCount(0);
    expect((await current(page)).id).toBe(second.id);
    await page.evaluate(() => window.__host.ui.documents.save());
    await leave(page);

    // Several sessions: the sentence does not name one, and the action opens the list.
    const third = await visit(page, names);
    expect([...third.offered].sort()).toEqual([first.id, second.id].sort());
    await expect(notice).toHaveCount(1);
    await expect(notice).toContainText('Resume a previous session?');
    await notice.getByRole('button', { name: 'Choose…', exact: true }).click();
    const list = page.locator('helios-document-list');
    await expect(list).toBeVisible();
    await expect(notice).toHaveCount(0);
    expect((await current(page)).id).toBe(third.id);
    // The list opens the session that is chosen.
    await page.evaluate((id) => window.__host.ui.documents.open(id), first.id);
    expect(await current(page)).toEqual({ id: first.id, size: 2.5 });
    await leave(page);

    // "Dismiss" is an answer too: the offer goes, the workspace of the visit stays, nothing is opened.
    const fourth = await visit(page, names);
    expect(fourth.offered.length).toBeGreaterThan(0);
    await expect(notice).toHaveCount(1);
    await notice.getByRole('button', { name: 'Dismiss', exact: true }).click();
    await expect(notice).toHaveCount(0);
    expect((await current(page)).id).toBe(fourth.id);
    await leave(page);
    watch.assertClean();
    expectOnlyKnownWarnings(watch);
  });
  test('shell-start-06: an interface the engine builds takes the session the engine began as its first workspace, and a second visit offers the first', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);
    // The engine makes the interface before it has stored its session: the first workspace is that session, not
    // a second one beside it.
    const made = async () => {
      await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
      await page.waitForFunction(() => window.__ui?.ready === true);
      return page.evaluate(async ({ names }) => {
        await window.__ui.create({
          storage: { type: 'browser', sessions: { dbName: names.dbName } },
          workspaceId: names.workspaceId,
          session: { autosave: true },
          warnOnUnsavedSessionChanges: false,
          ui: { preset: 'studio', documents: { draftDelay: 60, confirmLeave: false } },
        }, { width: 1100, height: 700 });
        const { helios } = window.__ui;
        const ui = helios.ui;
        await ui.ready;
        window.__host = { ui };
        return {
          id: ui.documents.current()?.id ?? null,
          session: helios.storage.sessionId ?? null,
          stored: (await helios.storage.listSessionSummaries({ includeFinished: true })).map((entry) => entry.id),
        };
      }, { names });
    };
    const first = await made();
    expect(first.id).toBe(first.session);
    expect(first.stored).toEqual([first.id]);
    await expect(page.locator('helios-notice')).toHaveCount(0);
    await page.evaluate(() => window.__host.ui.documents.save());
    await page.evaluate(() => window.__ui.helios.destroy());

    const second = await made();
    expect(second.id).toBe(second.session);
    expect(second.id).not.toBe(first.id);
    expect([...second.stored].sort()).toEqual([first.id, second.id].sort());
    const notice = page.locator('helios-notice');
    await expect(notice).toHaveCount(1);
    await expect(notice.getByRole('button', { name: 'Resume' })).toBeVisible();
    await notice.getByRole('button', { name: 'Resume' }).click();
    await expect.poll(() => page.evaluate(() => window.__host.ui.documents.current()?.id)).toBe(first.id);
    await expect(notice).toHaveCount(0);
    watch.assertClean();
    expectOnlyKnownWarnings(watch);
  });

  // A page that names the session of the visit (a link with a session id): the interface the engine builds opens
  // that session as its document while the engine starts. The engine then comes to its own restore of the session of
  // the visit, and must not load it a second time: the network would be replaced under the open document, which
  // would count as an edit.
  test('a session named by the page is opened once: the workspace starts saved on the first visit and on the next', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);
    const sessionId = `named-${names.workspaceId}`;
    const visitNamed = async () => {
      await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
      await page.waitForFunction(() => window.__ui?.ready === true);
      return page.evaluate(async ({ names, sessionId, key }) => {
        const seen = { replaced: 0, states: [] };
        const { Helios } = window.__ui;
        // Counted from the construction: the events of the start are the ones that matter.
        const original = Helios.prototype.replaceNetwork;
        Helios.prototype.replaceNetwork = function counted(...rest) { seen.replaced += 1; return original.apply(this, rest); };
        try {
          await window.__ui.create({
            storage: { type: 'browser', sessions: { dbName: names.dbName } },
            workspaceId: names.workspaceId,
            session: { autosave: true, id: sessionId, restoreNetwork: true },
            warnOnUnsavedSessionChanges: false,
            ui: { preset: 'studio', documents: { draftDelay: 60, confirmLeave: false } },
          }, { width: 1100, height: 700 });
        } finally {
          Helios.prototype.replaceNetwork = original;
        }
        const { helios } = window.__ui;
        const ui = helios.ui;
        await ui.ready;
        window.__host = { ui, key };
        ui.documents.addEventListener('helios-save-state', (event) => seen.states.push(event.detail.state));
        // Longer than the delay of a draft: a start that counted as an edit would be `dirty`, then `draft`.
        await new Promise((resolve) => setTimeout(resolve, 400));
        return {
          id: ui.documents.current()?.id ?? null,
          session: helios.storage.sessionId ?? null,
          state: ui.documents.state,
          states: seen.states,
          replaced: seen.replaced,
          size: ui.settings.get(key),
        };
      }, { names, sessionId, key: SIZE });
    };
    const first = await visitNamed();
    expect(first).toEqual({ id: sessionId, session: sessionId, state: 'saved', states: [], replaced: 0, size: 1 });
    // An edit, saved: the next visit shows it, loaded once.
    await page.evaluate(async () => {
      const { ui, key } = window.__host;
      ui.settings.set(key, 2.5, { source: 'ui' });
      await ui.documents.save();
    });
    await page.evaluate(() => window.__ui.helios.destroy());
    const second = await visitNamed();
    expect(second).toEqual({ id: sessionId, session: sessionId, state: 'saved', states: [], replaced: 1, size: 2.5 });
    watch.assertClean();
    expectOnlyKnownWarnings(watch);
  });

  test('shell-ui-02 (documents, the default): the studio of an instance that keeps a session has documents without the option; false, another preset and an instance without a session have none', async ({ page }, testInfo) => {
    const watch = watchPage(page);
    const names = storageNames(testInfo);
    const made = async (session, options) => {
      await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
      await page.waitForFunction(() => window.__ui?.ready === true);
      return page.evaluate(async ({ names, session, options }) => {
        await window.__ui.create({
          storage: { type: 'browser', sessions: { dbName: names.dbName } },
          workspaceId: names.workspaceId,
          ...(session ? { session: { autosave: true } } : {}),
          warnOnUnsavedSessionChanges: false,
        }, { width: 1100, height: 700 });
        const { lib, helios } = window.__ui;
        const ui = new lib.HeliosUI({ helios, ...options });
        await ui.ready;
        const result = {
          session: Boolean(helios.storage.sessionId),
          documents: ui.documents instanceof lib.DocumentController,
          catalog: ui.documents ? ui.documents.catalog instanceof lib.SessionCatalog : null,
          current: ui.documents?.current()?.id === helios.storage.sessionId,
          switch: ui.element.querySelector('helios-document-switch') !== null,
        };
        ui.destroy();
        return result;
      }, { names, session, options });
    };
    expect(await made(true, { preset: 'studio' })).toEqual({ session: true, documents: true, catalog: true, current: true, switch: true });
    expect(await made(true, { preset: 'studio', documents: false })).toMatchObject({ session: true, documents: false, switch: false });
    expect(await made(true, { preset: 'panels' })).toMatchObject({ session: true, documents: false, switch: false });
    // The storage could keep sessions, and the host did not turn them on.
    expect(await made(false, { preset: 'studio' })).toMatchObject({ session: false, documents: false, switch: false });
    watch.assertClean();
    expectOnlyKnownWarnings(watch);
  });
});
