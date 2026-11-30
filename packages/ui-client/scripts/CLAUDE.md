# scripts/
> L2 | Parent: ../CLAUDE.md

- `vite-widget-receiver.ts`: the standalone widget document entry, shared by dev and build.
- `check-theme-celadon.mjs`: the static contract check of the existing theme token bridge.
- `check-cjk-literals.mjs`: i18n I5 gate run by `npm run check:i18n` (and root `verify`): a TypeScript AST scan of `src/**/*.{ts,tsx}` string literals, template text and JSX text; any CJK character outside `src/i18n/locales/` fails with file:line. Comments are not scanned.
- `sprite/`: isolated services, browser assertions and the naming audit, for acceptance only. The Tauri-only native sprite tooling (Swift driver, native assert, debug trace) left with the Tauri shell on 2026-11-30.
- `desktop/`: the packaged Electron shell's acceptance: an isolated fixture that fills every view, the security/lifecycle assertions on the LumenEl test copy, and the E6 sandboxed-iframe isolation experiment.
- `widget/`: `ui-assert-widget-send.mts`, the Chromium + WebKit proof that a widget reaches the conversation only right after a trusted click or key press in it (jsdom cannot make a trusted event). Nothing here ships.
- `objects/`: evidence for the isometric objects (the pixel diff against phase 1, the easel's standalone page and its captures). Nothing here ships.

[PROTOCOL]: Update this header on change, then check CLAUDE.md
