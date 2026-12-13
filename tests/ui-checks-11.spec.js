// Open checks of docs/ui/spec/11_views_project_and_data.md, generated from the specification: the group ids of the
// built-in views (11 and 12) against the groups the views draw over a real Helios instance.
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const SPEC = new URL('../docs/ui/spec/', import.meta.url);

// The group ids each view's specification lists: the "Group ids" paragraph of the view's section, the ids in
// backticks up to the end of the first sentence. The Workspace view lists its groups in the "Group (id)" column of
// its tables, which tests/ui-view-tables.json holds as extracted from the specification.
function listedGroupIds() {
  const listed = {};
  for (const file of ['11_views_project_and_data.md', '12_views_appearance_and_output.md']) {
    const lines = readFileSync(new URL(file, SPEC), 'utf8').split('\n');
    let view = null;
    for (let index = 0; index < lines.length; index += 1) {
      const heading = /^## \d+\. .*\(`([a-z]+)`\)/.exec(lines[index]);
      if (heading) { view = heading[1]; continue; }
      if (/^## /.test(lines[index])) view = null;
      if (!view || !/Group ids/.test(lines[index])) continue;
      let text = lines[index].replace(/^.*Group ids:?/, '');
      let next = index + 1;
      while (!text.trim()) text = lines[next++];
      const sentence = text.split(/\.\s/)[0];
      listed[view] = new Set([...(listed[view] ?? []), ...[...sentence.matchAll(/`([a-z][a-z-]*)`/g)].map((match) => match[1])]);
    }
  }
  const rows = JSON.parse(readFileSync(new URL('./ui-view-tables.json', import.meta.url), 'utf8'));
  listed.workspace = new Set(rows.filter((row) => row.view === 'workspace').map((row) => row.group));
  return Object.fromEntries(Object.entries(listed).map(([view, ids]) => [view, [...ids].sort()]));
}

test.describe('ui-checks 11: the group ids of the built-in views', () => {
  test('views-view-09: the group ids of the views: every group of every built-in view has an id its specification lists, and every listed id is drawn', async ({ page }) => {
    const watch = watchPage(page);
    const listed = listedGroupIds();
    expect(Object.keys(listed).sort()).toEqual(['analyze', 'data', 'export', 'inspect', 'layout', 'mapping', 'scene', 'workspace']);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
    await page.waitForFunction(() => window.__ui?.ready === true);
    // With storage (Diagnostics) and documents (History, the workspace file) every group but one can be drawn:
    // the group "Session" of the Workspace view is what an interface without documents shows of the engine's
    // session, so that view is drawn a second time without them.
    await page.evaluate(() => window.__ui.create({ storage: true }, { width: 1300, height: 800 }));
    const drawn = await page.evaluate(async (views) => {
      const { lib, helios } = window.__ui;
      const ui = new lib.HeliosUI({ helios, preset: 'studio', shortcuts: false, documents: { catalog: new lib.MemoryCatalog(), confirmLeave: false } });
      await ui.ready;
      const settle = async () => {
        for (let index = 0; index < 4; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
        await new Promise((resolve) => setTimeout(resolve, 60));
      };
      const groupsOf = (id) => [...ui.panel(id).bodyElement.querySelectorAll('.helios-setting-group')].map((group) => group.resolvedGroupId);
      const result = {};
      for (const id of views) {
        const ids = new Set();
        for (const tab of Object.keys(ui.panels.get(id).tabs ?? { main: true })) {
          ui.open(id, { tab });
          await ui.panel(id).updateComplete;
          await settle();
          for (const group of groupsOf(id)) ids.add(group);
        }
        // The Layout view draws the groups of the algorithm chosen: each one in turn.
        if (id === 'layout') {
          for (const { value } of helios.behavior.layout.choices()) {
            helios.behavior.layout.type(value);
            await settle();
            await new Promise((resolve) => setTimeout(resolve, 150));
            for (const group of groupsOf(id)) ids.add(group);
          }
          helios.behavior.layout.type('static');
        }
        result[id] = [...ids].sort();
      }
      ui.destroy();
      const plain = new lib.HeliosUI({ helios, preset: 'studio', shortcuts: false, documents: false });
      await plain.ready;
      const withoutDocuments = new Set();
      for (const tab of Object.keys(plain.panels.get('workspace').tabs ?? { main: true })) {
        plain.open('workspace', { tab });
        await plain.panel('workspace').updateComplete;
        await settle();
        for (const group of plain.panel('workspace').bodyElement.querySelectorAll('.helios-setting-group')) withoutDocuments.add(group.resolvedGroupId);
      }
      plain.destroy();
      result.workspace = [...new Set([...result.workspace, ...withoutDocuments])].sort();
      return result;
    }, Object.keys(listed));
    // Per view: the drawn groups whose id is not listed, and the listed ids that are not drawn.
    const differences = {};
    for (const view of Object.keys(listed)) {
      const unlisted = drawn[view].filter((id) => !listed[view].includes(id));
      const missing = listed[view].filter((id) => !drawn[view].includes(id));
      if (unlisted.length || missing.length) differences[view] = { unlisted, missing };
    }
    expect(differences).toEqual({});
    watch.assertClean();
  });
});
