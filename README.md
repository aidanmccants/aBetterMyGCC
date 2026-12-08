# aBetterMyGCC

**[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/lnaeejdgpffaicnohajhhkpfkbfekkja)** · **[Install for Firefox](https://addons.mozilla.org/en-US/firefox/addon/a-better-mygcc/)**

An unofficial browser extension, for Chrome and Firefox, that gives Grove City College's myGCC portal a cleaner look and puts the things students check most in one place. It is not affiliated with or endorsed by Grove City College.

It works for anyone signed in to myGCC. Everything it shows comes from that person's own myGCC pages, and it stays in their browser on their computer.

## What it does

- **Dashboard on My Info:** your next class, today's classes with times, rooms and professors (or tomorrow's, once today is over), chapel credits, library and building hours, unmet degree requirements, and what's being served at Hicks or MAP right now. Home keeps announcements and a week calendar.
- **Course planner (Academics → Add/Drop Courses):**
  - Press **Save** on any search result to add that section to your plan.
  - Each result is tagged **Fits your schedule** or **Conflicts with …**, checked against what you're registered for plus your plan. A checkbox hides the sections that conflict.
  - The plan panel shows a week calendar, the professor, days, times, seats and any overlaps for each section.
  - **Add N courses** looks up each section's reference number and submits them through myGCC's "Add by Reference #" form, six at a time, until all are added.
  - **Load my plan** fills the six boxes and stops, so you can check them and press "Add Course(s)" yourself.
  - **Copy** puts the plan on your clipboard as text. **Download CSV** saves it as a spreadsheet file.
  - Sections you get registered for drop out of the plan automatically.
- **Plan with AI (optional):** paste the courses you need in plain English and an AI model searches myGCC, picks sections that fit your schedule, and adds them to your plan. Bring your own API key from Anthropic (Claude), OpenAI, xAI (Grok) or Google (Gemini). Add it from the extension's toolbar icon. It only builds the plan; you still register.
- **Term dropdowns:** the current term comes first, then upcoming terms, then past terms under a divider, colored by season (spring green, winter blue, fall amber-red, summer gold).
- **Search:** press Ctrl K (⌘ K on a Mac) or / on any myGCC page to jump to any page, course or service. It learns menus and page text as you visit pages. To search the text of every page (and to use Ask AI), choose **Index all pages** in the search box once: it reads each page in turn, about two minutes, with a progress bar. It never refreshes by itself; press **Refresh** there when you want it updated.
- **Look:** serif type, GCC crimson, light and dark mode. In dark mode, a contrast pass lightens any dark text or line and darkens any white box that myGCC hard-codes, including text staff paste into pages. Promo banners and decorative boxes are hidden; you can show the banners again from the popup.

## Version 1.1.0

- Redesigned forums and Quick Links, loading feedback, and an update summary.
- Campus announcement and event lists with readable titles.
- Building public and keycard hours with access restrictions; follow building links for official schedules. Breaks and holidays may differ.
- Feedback: write a note, optionally add a screenshot, then Copy and open Telegram (or Copy only / Email instead) and paste it. Nothing is sent automatically.

## Themes

Choose a design in the toolbar popup or Settings > Design themes. Automatic holiday themes are enabled by default and temporarily override the selected design on their scheduled dates; your selected theme returns afterward. Light/Dark/Auto remains separate. Themes ship as folders in `themes/`; there are no imported or personal themes. Autumn pixels includes code-generated SVG artwork and a subtle looping GIF banner with swaying trees and falling leaves, and runs November 15-26. Christmas pixels shows Grove City College at night in pixel art (Crawford Hall, Harbison Chapel, Rainbow Bridge, Staley Hall and Smith Hall) under blinking Christmas lights, with gently falling snow behind the page, and runs November 27-January 1. Turn off Animate theme artwork in the popup or Settings to keep it still; OS reduced-motion preferences always use the original static SVG.

Theme sources live in the workspace's `themes/<name>/` folders; run `node themes/build.cjs` to package them into this extension's `themes/` folder. See the workspace `themes/README.md` and `themes/DESIGN.md` for the workflow and token map. `themes/manifest.json` defines installed packs and the default.

Building hours include public/keycard schedules from the campus-hours page, plus 35 facilities in an expandable list. Official source links require GCC sign-in; breaks and athletic events may change access.

## Install

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose this `abettermygcc` folder.

After changing any file here, click the reload arrow on the extension's card in `chrome://extensions`, then refresh myGCC.
4. Open https://my.gcc.edu and sign in.

Click the extension's icon to turn the look, the dashboard or the promo banners on or off, and to pick light, dark or automatic.

## Privacy

- The extension reads myGCC only when you ask it to (Index all pages, Ask AI, Plan with AI, Show requirement details, Load or Refresh on the My Info schedule and degree cards, GCC Wrapped), plus the Home calendar's week, which is asked for only after Home has finished loading. Everything else on the dashboard is saved from pages you open yourself; chapel numbers update every time you open My Info, from the chapel frame myGCC shows there. myGCC handles one request per person at a time, so a read in the background would make your next click wait.
- Data saved from myGCC (schedule, chapel, degree progress, your plan) is stored in `chrome.storage.local` on your computer. The dashboard does not read your account balance, but the search index keeps text from myGCC pages, which can include Financial pages. It's saved per signed-in person, and the copies saved from your pages (schedule, degree progress and GPA, chapel, search index, GCC Wrapped) are removed when myGCC shows its signed-out page. Your saved course plan is kept so it is still there next time.
  - Known limit: a person is recognized by the name myGCC shows in its welcome bar, because no unique ID has been confirmed in myGCC's pages yet. Two people with exactly the same name on one computer would be treated as one person (their saved course plans would be shared). Signing out still clears the cached data.
- The only request to a site other than myGCC is for public dining menus from Nutrislice (`gcc.api.nutrislice.com`), the service the dining halls use for their menus. Nothing about you is sent.
- The Source Serif 4 font loads from Google Fonts.
- Plan with AI and Ask AI are off until you add a key. Both send data only to the AI service you chose, using your key:
  - **Plan with AI** sends your request, your registered/planned course codes and times, and course search results.
  - **Ask AI** (the question box in Ctrl K search) sends your question and text from the myGCC pages it reads to answer it: up to about 6,000 characters per page, plus short excerpts of pages that match its searches. That text can include whatever those pages say about you.
  - Ask AI never opens or sends financial pages (anything under Financial, the account balance, CashNet) or the GPA pages it knows by address (the Degree Progress, grade and transcript portlets). It also never opens files, or links that sign out, delete, drop or register. A page it does not recognize as private is treated like any other page.
- The key is stored in the browser's extension storage on your computer and is sent only to the AI service it belongs to. Within the extension, only the Settings page (which saves it) and the background worker (which uses it) read it; the scripts that run on myGCC pages never do, though the browser itself does not block them from that storage.

## Notes

- Chapel attendance is read from the chapel frame on `custom.gcc.edu`, which myGCC itself embeds.
- Batch add uses only myGCC's own forms. It never touches the Drop checkboxes. Clicking **Add N courses** asks you to confirm before anything is submitted.

## License

The code is under the [MIT License](LICENSE): use it, change it and share it. That license does not cover the aBetterMyGCC name, icons or logo; a copy or fork needs its own name and icon. Improvements are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).

## For developers

- [AGENTS.md](AGENTS.md): how to run the tests, the rules that are easy to break, and how to test in the demo.
- [docs/STATE_MACHINES.md](docs/STATE_MACHINES.md): every state machine (registration job, dashboard data, AI setup, AI runs), the handoff keys and their expiry times, and known limitations.
- [docs/LOADING.md](docs/LOADING.md): how the extension loads myGCC data (only when the student asks, with Load and Refresh buttons) and keeps pages fast.
- [CONTRIBUTING.md](CONTRIBUTING.md): sending an improvement.
- Tests: `npm test`.

## Development / Releasing

Node 22 or newer; nothing to install.

- `npm test`: the unit tests (`node --test tests/`).
- `npm run check`: repository checks: every `.js` file parses; `manifest.json` is MV3 and every file it names exists; the script lists in `manifest.json`, `demo/index.html` and `FILES` in `src/devreload.js` agree; the four `DEFAULTS` copies are identical; `package.json` and `manifest.json` have the same version.
- `npm run release -- <patch|minor|major|x.y.z|none> [--dry-run]` (`none`: tag the current version without bumping or committing): needs a clean working tree and the `zip` command. Runs the tests and checks, sets the version in `manifest.json` and `package.json`, builds `dist/abettermygcc-<version>.zip`, commits `Release vX.Y.Z` and makes the tag `vX.Y.Z`. It does not push; it prints the push command. `--dry-run` shows what it would do without changing anything.
- `node scripts/pack.js`: builds the zip for the current version without releasing.
- `node scripts/pack.js --firefox`: builds `dist/abettermygcc-<version>-firefox.zip`, the same files with a Firefox manifest: the background runs as an event page from `background.scripts` (the worker's `importScripts` files, then `src/background.js`), and `browser_specific_settings.gecko` holds the add-on ID and `strict_min_version` 140 (`gecko_android`: 142, the first Android release that reads `data_collection_permissions`). `data_collection_permissions` requires nothing; Compare online's types are optional, and in Firefox the button first opens `src/compare/consent.html`, which asks for them. To try it: `about:debugging` > This Firefox > Load Temporary Add-on, and pick the zip.

GitHub Actions runs the tests and checks on every pull request and push to `master` (`.github/workflows/ci.yml`). Pushing a `v*.*.*` tag runs them again, checks the tag matches `manifest.json`, and publishes a GitHub release with the Chrome zip and the Firefox build (`.github/workflows/release.yml`; see Firefox below). A new release's notes start with the Chrome Web Store and Firefox Add-ons links (`STORE_LINKS` in that workflow), above GitHub's generated list of changes.

To release from GitHub without a local checkout: Actions > Release > Run workflow, pick the branch (for example `release-1.2`), then choose:

- **Browsers to release**: `both`, `chrome` or `firefox`.
- **Version bump**: `patch`, `minor`, `major` or `none`. `none` releases the version already in `manifest.json` without bumping it. If that version is already tagged, nothing is retagged and the chosen builds are added to its existing GitHub release (for example, to add the Firefox build to a release that only has Chrome). For an exact version, run `npm run release -- x.y.z` locally and push the tag.

It runs the tests and checks, bumps the version, commits `Release vX.Y.Z`, tags and pushes both, then builds and publishes the release. Tick **Dry run** to see the plan without changing anything. A tag pushed by hand always releases both browsers. Branches are named `release-X.Y`, never `vX.Y.Z`, so they can't clash with tags.

### Theme and Wrapped dates

Holiday themes (`holiday.start` / `end` in `themes/<id>/theme.json`) and the Wrapped windows (`AVAILABILITY` in `src/wrapped.js`) turn on and off by date every year. To change one from GitHub: Actions > Change dates > Run workflow, on `master`:

- **What to change**: a holiday theme, `wrapped-fall` or `wrapped-spring`. `show dates` lists them all and changes nothing.
- **Start** and **End**: `MM-DD`, both days included. An end before the start runs across New Year (`12-01` to `01-09`).
- **Release afterwards**: `patch` starts the Release workflow (both browsers) once the change is pushed.

It checks the dates, runs the tests and checks, then commits `Dates: <what> <start> to <end>`. The dates are built into the extension, so students only get them in a release. Locally: `node scripts/dates.js` lists them; `node scripts/dates.js <what> <start> <end>` changes one. A new holiday theme also goes in the workflow's **What to change** list (a test checks they match).

### Firefox

The Release workflow builds the Firefox version alongside the Chrome one (unless you pick `chrome` only). It builds the Firefox zip, lints it with Mozilla's `web-ext lint`, and attaches it to the GitHub release. CI builds and lints it on every pull request too.

Firefox installs only signed add-ons for good. Either upload the attached Firefox zip yourself on addons.mozilla.org (Developer Hub > Submit a New Add-on, or Upload New Version), or let the workflow sign it: add two repository secrets from addons.mozilla.org (Developer Hub > Tools > Manage API Keys), `AMO_JWT_ISSUER` and `AMO_JWT_SECRET`. With them set, each Firefox release is signed on the **unlisted** channel and the signed `abettermygcc-<version>-firefox.xpi` is attached as well.

The add-on ID (`GECKO_ID` in `scripts/pack.js`) is permanent once a version is signed. Do not change it.
