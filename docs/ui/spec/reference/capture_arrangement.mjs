// Captures an arrangement as the Studio workspace mockup writes it, for the
// fixture tests/fixtures/arrangement-mockup.json (07_docks_and_arrangement.md,
// check docks-model-05).
//
// The mockup is opened from a local checkout of heliosweb-dev: every request
// is answered from its files, so no server is needed. The deployed site has a
// folder of built libraries (docs/assets/vendor/helios); here those requests
// are answered from the builds of the Helios Web checkout: its dist/ folder
// (run "npm run build" first) and the dist/ folder of its helios-network
// package. The mockup keeps its arrangement in a function of studio.js; the
// answer for that one file has a line added that makes the function reachable
// from the page.
//
// Usage:
//   node capture_arrangement.mjs <heliosweb-dev checkout> <Helios Web checkout> [output file]
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { extname, resolve, sep } from 'node:path';

const [site, checkout, outputArg] = process.argv.slice(2);
if (!site || !checkout) throw new Error('Pass the heliosweb-dev checkout and the Helios Web checkout.');
const root = resolve(site);
const output = resolve(outputArg ?? resolve(checkout, 'tests/fixtures/arrangement-mockup.json'));
const { chromium } = createRequire(resolve(checkout, 'package.json'))('playwright');
// No server listens here: every request is answered below. A localhost address is a secure
// context, which the mockup needs (crypto.randomUUID).
const origin = 'http://localhost:8719';
const vendorPath = '/docs/assets/vendor/helios/';
const vendors = [resolve(checkout, 'dist'), resolve(checkout, 'node_modules/helios-network/dist')];
const types = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.png': 'image/png',
  '.woff2': 'font/woff2', '.txt': 'text/plain', '.md': 'text/markdown',
};

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  const errors = [];
  const missing = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.setDefaultTimeout(8000);
  await page.route(origin + '/**', async (route) => {
    let path = decodeURIComponent(new URL(route.request().url()).pathname);
    if (path.endsWith('/')) path += 'index.html';
    // The page icon is a file of the website, which is not in this checkout.
    if (path === '/docs/assets/helios-mark.svg') {
      return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
    }
    const folders = path.startsWith(vendorPath) ? vendors : [root];
    const name = path.startsWith(vendorPath) ? path.slice(vendorPath.length) : path;
    let file = '';
    let body = null;
    for (const folder of folders) {
      file = resolve(folder, './' + name);
      if (!file.startsWith(folder + sep)) return route.fulfill({ status: 403, body: '' });
      try {
        body = await readFile(file);
        break;
      } catch {
        // The next folder may have it.
      }
    }
    if (!body) {
      missing.push(path);
      return route.fulfill({ status: 404, body: '' });
    }
    if (path === vendorPath + 'helios-web.es.js') {
      // The site's copy imports the network library that lies beside it.
      body = Buffer.from(body.toString('utf8').replace(/from\s*"helios-network"/g, 'from "./helios-network.js"'));
    }
    if (path.endsWith('/concepts/workspace/studio/studio.js')) {
      body = Buffer.concat([body, Buffer.from('\nwindow.__arrangeSnapshot = arrangeSnapshot;\n')]);
    }
    return route.fulfill({ status: 200, contentType: types[extname(file)] ?? 'application/octet-stream', body });
  });

  await page.goto(origin + '/concepts/workspace/studio/?renderer=webgl');
  try {
    await page.waitForSelector('body[data-ready]', { timeout: 60000 });
  } catch (error) {
    throw new Error('The mockup did not start. Files that were not found: ' + (missing.join(', ') || 'none')
      + '. Errors of the page: ' + (errors.join(' | ').slice(0, 2000) || 'none') + '.', { cause: error });
  }
  const panel = (key) => page.locator('.module[data-key="' + key + '"]');
  const nav = (key) => page.locator('#nav [data-panel="' + key + '"]').click();
  const place = async (key, name) => {
    await panel(key).locator('.place').click();
    await page.getByRole('button', { name, exact: true }).click();
  };

  // Every place in use: two panels on the left, one on the right, one above, one below, one window.
  await place('workspace', 'Attach left');
  await nav('style');
  await place('style', 'Attach left');
  await nav('scene');
  await place('scene', 'Attach right');
  await panel('scene').getByRole('tab', { name: 'Camera' }).click();
  await nav('data');
  await place('data', 'Attach below graph');
  await nav('motion');
  await place('motion', 'Attach above graph');
  await nav('output');
  await place('output', 'Float on canvas');
  // A panel that is opened and closed again is remembered.
  await nav('explore');
  await panel('explore').getByRole('button', { name: 'Close Inspect & select' }).click();
  // Sizes the user chose.
  await page.getByRole('separator', { name: 'Resize right dock', exact: true }).press('ArrowLeft');
  await page.getByRole('separator', { name: 'Resize bottom dock', exact: true }).press('ArrowDown');
  // One corner given to a side dock.
  await page.getByRole('button', { name: 'Give top row priority over left dock' }).press('Enter');

  const places = await page.evaluate(() => Object.fromEntries(['left', 'right', 'top', 'bottom', 'floats']
    .map((id) => [id, [...document.getElementById(id).children].filter((box) => box.classList.contains('module')).map((box) => box.dataset.key)])));
  const snapshot = await page.evaluate(() => window.__arrangeSnapshot());
  if (errors.length) throw new Error('The mockup reported errors: ' + errors.join('; '));
  const commit = execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  await writeFile(output, JSON.stringify({
    source: 'arrangeSnapshot() of concepts/workspace/studio/studio.js, heliosweb-dev commit ' + commit + '. Written by docs/ui/spec/reference/capture_arrangement.mjs; do not edit by hand.',
    viewport: { width: 1500, height: 900 },
    page: places,
    arrangement: snapshot,
  }, null, 2) + '\n');
  console.log('Wrote ' + output);
  console.log(JSON.stringify(places));
} finally {
  await browser.close();
}
