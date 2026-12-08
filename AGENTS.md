# Notes for anyone (or any agent) changing this extension

Plain JavaScript, no build step, no runtime dependencies. Each file in `src/` is an IIFE; shared helpers are on `window.GCCX` (`src/lib.js`, `src/machines.js`).

## Tests
- Run `npm test` (which runs `node --test tests/`). No install needed.
- Run `npm run check` too (`scripts/check.js`): syntax, manifest files, script lists, `DEFAULTS`, versions. CI runs both and must pass.
- Release with `npm run release -- patch` (see README, Development / Releasing). Do not edit the version by hand in only one of `manifest.json` / `package.json`.
- `tests/helpers.js` loads the browser scripts unchanged. State tables are written out by hand in their tests, so a table change must be made in both places.

## Seeing state while it runs
- Elements carry `data-gccx-state`: the plan drawer, dashboard cards, the Plan with AI panel, the Ask AI answer box, the AI section of Settings.
- The Logs page (`logs/log.html`, Settings > Help > Open live log) shows every state change under **State changes**.
- Tables and diagrams: `docs/STATE_MACHINES.md`.

## Read when needed
- Adding anything that reads myGCC data, a stylesheet rule that depends on other elements, or a change to theme painting: read `docs/LOADING.md` first. It covers lazy loading with Load/Refresh buttons, the style-cost rules, the theme's early paint, measuring speed and live testing.
- Changing a state machine: `docs/STATE_MACHINES.md`.

## Rules that are easy to break
- **`DEFAULTS` is duplicated in four files**: `src/content.js`, `src/onboarding.js`, `options/options.js`, `popup/popup.js`. Change all four together.
- **Script lists must match**: `manifest.json` `content_scripts`, `demo/index.html`, and `FILES` in `src/devreload.js`.
- **Escape everything rendered.** Anything from myGCC, Nutrislice or an AI model goes through `esc()` before `innerHTML`, or use `textContent`.
- **Never touch Drop.** Registration needs two clicks (Register all, then Register) and never touches Drop checkboxes. Only a `register` job can reach the Add Course(s) click.
- **No myGCC read the student did not ask for.** myGCC serves one request per student at a time, so a background read makes their next page wait. Read myGCC only right after a student action (the one exception: the Home calendar's week, one events API call after Home has finished loading), through `GCCX.readPage(url, init, why)` (`tests/pageindex.test.js` checks), and save what a page shows when the student opens it instead (`scrapeCurrentPage` in `content.js`). See docs/STATE_MACHINES.md, "Why nothing reads in the background".
- **No `:has()` on an ancestor in a content-script stylesheet** (`A:has(x) B`, also inside `:not()`). Chrome then rechecks much of the page on every DOM insertion; on My Info that added about a second of style work while it loaded. Give the element a `gxh-` class in `MARKS` (`src/lib.js`) and call `GCCX.mark()` after building the DOM it depends on; `:has()` on the styled element itself is fine (`tests/hasmarks.test.js` checks). Likewise keep `::selection` on the root (`html.gccx::selection`), never as a descendant rule.
- **Do not send students straight to `CashNetLink.aspx`.** Opened from the dashboard it answered "access denied" (1.2.3); myGCC's own "Go to CASHNet" button is on its Student Accounts page, so link there (`CASHNET_URL` in `content.js`).
- **URLs the extension fetches go through `GCCX.safeUrl`.**
- **No content script reads the `ai` storage record** (`tests/aikey.test.js`).
- Keep existing `chrome.storage.local` and `sessionStorage` key names. If a stored shape changes, convert old values when they are read.
- No new permissions, dependencies, bundlers or frameworks.

## Testing in a browser
Test in the demo, never against live my.gcc.edu: Settings > Help > Open demo, or `chrome-extension://<id>/demo/index.html`. Read `demo/HANDOFF.md` first.
