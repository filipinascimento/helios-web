// The app page (`/`, docs/app/main.js) with the workspace interface: the list of workspaces offers the two sample
// networks of the mockup, and opening one makes it a workspace of its own, with its own session
// (docs/ui/spec/13_shell_and_documents.md, section 5.2: examples). The page under test is the app itself, so the
// test opens `/` and not a fixture.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const read = (page) => page.evaluate(() => {
  const ui = window.__heliosUI;
  const current = ui.documents.current();
  return {
    id: current?.id ?? null,
    name: current?.name ?? null,
    state: ui.documents.state,
    session: ui.helios.storage.sessionId ?? null,
    nodes: ui.helios.network.nodeCount,
    edges: ui.helios.network.edgeCount,
    attributes: ui.helios.network.getNodeAttributeNames().filter((name) => !name.startsWith('_')).sort(),
  };
});

test.describe('The app page: sample networks', () => {
  test.describe.configure({ timeout: 120000 });

  test('the list of workspaces offers Karate club and Les Misérables; each opens as a workspace of its own', async ({ page }) => {
    const watch = watchPage(page);
    await page.goto('/?interface=studio&renderer=webgl&nodes=120&startup=0');
    await page.waitForFunction(() => window.__heliosUI?.documents?.current?.() != null, null, { timeout: 90000 });
    const first = await read(page);
    expect(first).toMatchObject({ nodes: 120, session: first.id });

    const offered = await page.evaluate(() => window.__heliosUI.documents.examples.map(({ id, name, icon, nodes, edges }) => ({ id, name, icon, nodes, edges })));
    expect(offered).toEqual([
      { id: 'example-karate', name: 'Karate club', icon: 'club', nodes: 34, edges: 78 },
      { id: 'example-characters', name: 'Les Misérables', icon: 'cast', nodes: 77, edges: 254 },
    ]);

    // Through the interface: the switch at the top of the rail opens the list, which has the examples.
    await page.locator('helios-document-switch').getByRole('button').first().click();
    const list = page.locator('helios-document-list');
    const examples = list.getByRole('region', { name: 'Examples' });
    await expect(examples.getByRole('button', { name: 'Open Karate club' })).toContainText('34 nodes · 78 edges');
    await expect(examples.getByRole('button', { name: 'Open Les Misérables' })).toContainText('77 nodes · 254 edges');
    await examples.getByRole('button', { name: 'Open Karate club' }).click();
    await expect.poll(async () => (await read(page)).id, { timeout: 30000 }).toBe('example-karate');
    await expect.poll(async () => (await read(page)).state).toBe('saved');
    const karate = await read(page);
    expect(karate).toMatchObject({ name: 'Karate club', session: 'example-karate', nodes: 34, edges: 78 });
    expect(karate.attributes).toEqual(expect.arrayContaining(['Club', 'Degree', 'Name']));
    // What the example configured: the clubs as the node colours.
    expect(await page.evaluate(() => window.__heliosUI.helios.behavior.mappers.getChannelConfig('node', 'color')))
      .toMatchObject({ type: 'categorical', attributes: 'Club' });

    await page.evaluate(() => window.__heliosUI.documents.openExample(window.__heliosUI.documents.examples[1]));
    expect(await read(page)).toMatchObject({ id: 'example-characters', name: 'Les Misérables', session: 'example-characters', nodes: 77, edges: 254, state: 'saved' });

    // Each is a workspace now: the first network of the page and the two examples, none mixed into another.
    const listed = await page.evaluate(async () => (await window.__heliosUI.documents.list()).map(({ id }) => id));
    expect(listed.sort()).toEqual([first.id, 'example-karate', 'example-characters'].sort());
    await page.evaluate(() => window.__heliosUI.documents.open('example-karate'));
    expect(await read(page)).toMatchObject({ id: 'example-karate', nodes: 34, edges: 78 });
    await page.evaluate((id) => window.__heliosUI.documents.open(id), first.id);
    expect(await read(page)).toMatchObject({ id: first.id, nodes: 120 });

    watch.assertClean();
  });
});
