function parseExperimentEnvironment() {
  const raw = process.env.HELIOS_LABEL_EXPERIMENTS;
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError('HELIOS_LABEL_EXPERIMENTS must contain a JSON object');
  }
  return parsed;
}

const EXPERIMENTS = parseExperimentEnvironment();
const DETAILED_TIMINGS = process.env.HELIOS_LABEL_DETAILED_TIMINGS === '1';

/** Installs non-persisted experiment modes before the app constructs Helios. */
export async function installLabelExperimentHarness(page) {
  if (!EXPERIMENTS && !DETAILED_TIMINGS) return;
  await page.addInitScript(({ experiments, detailedTimings }) => {
    window.__HELIOS_LABEL_EXPERIMENTS__ = experiments;
    window.__HELIOS_LABEL_DETAILED_TIMINGS__ = detailedTimings;
  }, {
    experiments: EXPERIMENTS,
    detailedTimings: DETAILED_TIMINGS,
  });
}

export function labelExperimentMetadata() {
  return {
    experiments: EXPERIMENTS ? { ...EXPERIMENTS } : null,
    detailedTimings: DETAILED_TIMINGS,
  };
}
