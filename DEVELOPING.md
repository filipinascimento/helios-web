## Development and Tests

### End-to-end tests (Playwright)

- Default (headless Chromium):
  ```bash
  npm run test:e2e -- --reporter=dot --project=chromium
  ```

- WebGPU (headed Chromium, if supported by your GPU/OS/driver):
  ```bash
  npx playwright test tests/rendering-options.spec.js \
    --project=chromium-webgpu-headed \
    --reporter=dot
  ```
  The `chromium-webgpu-headed` project enables flags:
  - `--enable-unsafe-webgpu`
  - `--disable-dawn-features=disallow_unsafe_apis`
  - `--use-angle=metal` (macOS; adjust to `vulkan`/`d3d11`/`d3d12` on other platforms)

  Notes:
  - The WebGPU visual test will still skip if `navigator.gpu` is unavailable in your environment.
  - Headless WebGPU is not generally available; use the headed project above.

### Dev server
```bash
npm run dev
```

### Build
```bash
npm run build
```

### Public type declarations

`npm run types:generate` rebuilds `src/index.d.ts` from the package exports, JSDoc, and the explicit overloads and interfaces in `src/types/public-api.d.ts`. The library build runs the generator automatically. `npm run types:check` checks for drift and compiles a strict consumer against the package entry. It also runs before the unit suite.

For a new option set, export a frozen string-valued object and a same-name JSDoc value union in `src/apiValues.js`, and re-export it from `src/index.js`. Document each named value and its string in the constant’s JSDoc so the website can display both. Use JSDoc `@overload` on a fluent method when getting and setting have different return types. The website API reference reads the implementation JSDoc directly.
