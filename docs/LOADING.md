# Loading data and keeping pages fast

Read this before you add anything that needs myGCC data, a new stylesheet rule that depends on other elements, or a change to when the theme paints. It records what 1.3.0 and 1.3.1 learned, so the next release does not learn it again.

The goal: **a page with the extension is never slower than the same page without it.**

## 1. Lazy loading: read myGCC only when the student asks

myGCC (Jenzabar JICS) serves **one request per signed-in student at a time**. Measured live in December 2026: Home loads in 0.4 s alone, but in 5 s when it is sent behind a course page. A read the browser has abandoned still holds the line for about 5 s. A read in the background therefore makes the student's next click wait. They see that as "myGCC got slow".

So every piece of myGCC data comes from one of three places, in this order:

1. **The page the student is on.** `scrapeCurrentPage()` (`src/content.js`) saves what the page already shows: schedule, degree, standing, registration, chapel and term options. This costs no request.
2. **A saved copy.** `keep(key, data, user)` stores `{ts, user, data}` in `chrome.storage.local`. `ts` means "last seen on myGCC". It moves forward at most once an hour when the data has not changed.
3. **A read the student asked for**, for example by pressing a button. This is the only time the extension sends a request to myGCC.

There is one exception: the Home calendar's week. That is one events API call, about 60 ms, sent after Home has finished loading.

### The pattern for a card or panel that needs myGCC data

The model is the My Info schedule and degree cards (`loadCard`, `loadBtn` in `src/content.js`):

| What is saved | What the card shows |
|---|---|
| nothing | a **Load ...** button with the data's name ("Load degree information"), not an empty space |
| a copy | the copy, with "Last updated" and a small **Refresh** button |
| a read in progress | the button, disabled, reading "Loading…" or "Refreshing…". All other load buttons are disabled too, because myGCC takes one request at a time. |
| the read failed | the old copy with a short note (`stale`), or "Couldn't load ..." with **Try again** (`error`) |
| the page listed nothing | a plain sentence ("No classes on your schedule this term.") with Refresh |

Rules:
- **Never hide a feature to save a request.** Replace the automatic read with a button. In 1.3.1 the schedule and degree cards first disappeared when their background reads were removed. Students could not tell how to get them back.
- **Read once, then save.** After a Load, the next visit shows the saved copy with no request.
- **Do not refresh on a timer or on page open.** Refresh is a button.
- **Every read goes through `GCCX.readPage(url, init, why)`** (`src/lib.js`). `why` is the student's action in words, for example `'Load degree information (My Info)'`. It appears in the live log as `myGCC read: <path> · <ms> · <why>`. `tests/pageindex.test.js` fails if a script fetches myGCC another way.
- **Card states use the card machine** (`GCCX.machines.card`, `cardEvent`), with the events LOADED, EMPTY, STALE, FAILED and REFRESH. If you add a state, change `src/machines.js`, its test and `docs/STATE_MACHINES.md` together.
- **Read-only.** A read may follow a page's own "view" postback (for example Degree Progress → View Details). It must never submit a form that changes anything.
- **Long jobs run one at a time.** `runIndex()` chains each run after the one before, so two runs never send requests together.

### Merging a saved copy with a page that shows less

A page can show only part of a record. For example, My Info shows only some of the standing figures. Merge the new figures into the old copy instead of overwriting it: keep each old field that the new copy leaves `null`. Otherwise a short page wipes data that a fuller page saved.

## 2. Stylesheets: no `:has()` on an ancestor

In a content script, a rule such as `A:has(x) B`, including one inside `:not()`, makes Chrome recheck much of the page on every DOM insertion. On My Info that added about 1 s of style work while the page loaded.

- Put the condition in `MARKS` (`src/lib.js`) as `['gxh-name', 'selector with :has()']` and style `.gxh-name` instead. `GCCX.mark()` sets the classes when the page is parsed and at load.
- Code that adds an element a selector depends on calls `X.mark()` again. If it adds many, batch the calls with a microtask, as `markSoon` in `src/builder.js` does.
- `:has()` on the element being styled itself (`B:has(x)`) is cheap and can stay.
- Keep `::selection` on the root (`html.gccx::selection`). A descendant `::selection` rule costs the same.
- `tests/hasmarks.test.js` checks all of this.

## 3. Theme: paint once, in the right mode

The theme runtime paints the last theme from `localStorage` (`gccx-theme-last`) before the theme packs load, so the page does not flash. It may do that only when:
- the saved mode (light or dark, after resolving "auto" against the system) matches the current mode, and
- the saved design theme matches the current one.

If either differs, it waits for the packs. If the mode changes during the early paint, it repaints the baked GCC theme in the new mode. `tests/themecache.test.js` covers these cases.

The packs come from the background worker. If its reply never arrives (the worker restarted mid-request) or comes back with errors, the page keeps the saved theme and asks again, at most twice (after 250 ms, then 1 s). A reply that is not complete is never saved as the last theme. In 1.3.1 and earlier, one bad reply showed the GCC theme on that page and, once saved, at the start of the next page. The worker keeps a load in memory only when it had no errors; `tests/themepacks.test.js` checks that every shipped pack loads cleanly, so a released build never re-reads the packs on each page.

## 4. Measuring speed

- Compare the same page with the extension on and off, several runs each. myGCC's own time varies by seconds, so one run means nothing.
- Look at first paint, LCP and long animation frames (LoAF), not only total load time. In 1.3.1, first paint and LCP were the same as or better than without the extension. Total load time was within server noise.
- Put any measuring probe in its own file. Remove it, and its manifest and demo entries, before you commit.

## 5. Testing

- Test in the demo first (`demo/HANDOFF.md`).
- On live my.gcc.edu: GET only. No form submits, no postbacks, never Register or Drop, never CashNet. Sign-in is the student's own.
- Pages that open only through a postback, such as Advanced Search, are checked in the demo only.
- Browser agents cannot open `chrome-extension://` pages. Check Settings, the popup and the live log by hand before each release.
- When myGCC's markup changes, keep the old parser and add a fallback for the new markup. Add a test that uses the live markup (see the forum recent-posts case in `tests/feed.test.js`).

## 6. Removing dead code

A name is dead only when a search of `src/ options/ popup/ logs/ demo/ tests/ scripts/ themes/` finds no use. The search must include names built from strings (`'is-' + kind`, `` `gw-slide--${x}` ``). Never remove storage key names, `DEFAULTS` entries or script-list entries just because nothing reads them. Old installs may still hold those keys (for example `navDraft`, which sign-out still clears).
