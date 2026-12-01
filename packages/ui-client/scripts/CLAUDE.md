# scripts/
> L2 | Parent: ../CLAUDE.md

- `vite-widget-receiver.ts`: the standalone widget document entry, shared by dev and build.
- `vite-visual-kit.ts`: the browser half of the visual origin. The dev server answers `/visual-receiver.html` and `/visual-kit/*` with `Access-Control-Allow-Origin: *` (dev only: the page is an opaque origin, so its module imports are CORS requests); the build copies only the three libraries' exact vendored files into `dist/visual-kit/vendor/`. The shell half is `electron/visual.ts`, which serves the same built files with `Access-Control-Allow-Origin: null`.
- `check-theme-celadon.mjs`: the static contract check of the existing theme token bridge.
- `check-cjk-literals.mjs`: i18n I5 gate run by `npm run check:i18n` (and root `verify`): a TypeScript AST scan of `src/**/*.{ts,tsx}` string literals, template text and JSX text; any CJK character outside `src/i18n/locales/` fails with file:line. Comments are not scanned.
- `sprite/`: isolated services, browser assertions (the reading, visuals, guard and page error feedback among them) and the naming audit, for acceptance only. The Tauri-only native sprite tooling (Swift driver, native assert, debug trace) left with the Tauri shell on 2026-11-30.
- `desktop/`: the packaged Electron shell's acceptance: an isolated fixture that fills every view, the security/lifecycle assertions on the LumenEl test copy, the visual and widget recovery assertions (one stuck page or widget breaks only itself), and the E6 sandboxed-iframe isolation experiment.
- `widget/`: `ui-assert-widget-send.mts`, the Chromium + WebKit proof that a widget reaches the conversation only right after a trusted click or key press in it (jsdom cannot make a trusted event). Nothing here ships.
- `objects/`: evidence for the isometric objects (the pixel diff against phase 1, the easel's standalone page and its captures). Nothing here ships.

[PROTOCOL]: Update this header on change, then check CLAUDE.md
