import { test, expect } from '@playwright/test';
import {
  installLabelExperimentHarness,
  labelExperimentMetadata,
} from './helpers/labelExperimentHarness.js';

test.beforeEach(async ({ page }) => installLabelExperimentHarness(page));

test('internal label experiments reach the runtime without entering public state', async ({ page }) => {
  await page.goto(process.env.HELIOS_LABEL_TEST_URL ?? '/?session=0');
  await page.waitForFunction(() => Boolean(
    window.__helios?.ready
    && window.__helios?.behavior?.labels?.getDiagnostics,
  ));
  const actual = await page.evaluate(() => {
    const labels = window.__helios.behavior.labels;
    const diagnostics = labels.getDiagnostics({ includeHistory: false });
    return {
      experiments: diagnostics.experiments,
      timingsEnabled: diagnostics.timings?.enabled === true,
      publicState: labels.labels(),
    };
  });
  const expected = labelExperimentMetadata();
  for (const [key, value] of Object.entries(expected.experiments ?? {})) {
    expect(actual.experiments[key]).toBe(value);
  }
  expect(actual.timingsEnabled).toBe(expected.detailedTimings);
  expect(actual.publicState.experiments).toBeUndefined();
  expect(actual.publicState.detailedTimings).toBeUndefined();
});
