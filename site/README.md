# abettermygcc.mccants.link

The extension's promo site: what it does, where to get it, the terms and the privacy policy. A Cloudflare Worker with static files only (`public/`), no Worker script. It is not part of the extension: `scripts/pack.js` zips only `manifest.json src options popup logs icons themes demo`.

| Path | File |
|---|---|
| `/` | `public/index.html`: hero, three features, themes, what it needs, download |
| `/how-to` | `public/how-to.html`, how to use each feature (`/help` and `/guide` redirect here) |
| `/terms` | `public/terms.html` (`/terms-of-use` redirects here) |
| `/privacy` | `public/privacy.html` (`/privacy.html`, `/privacypolicy` and `/privacy-policy` redirect here) |
| `/chrome`, `/firefox` | redirects to the store pages (`public/_redirects`) |
| anything else | `public/404.html` |

`public/_headers` sets a strict CSP: no inline `<style>` or `<script>`, no outside scripts, fonts or images. The one script is `public/theme.js`, the light/dark button: it follows the visitor's system until they press the button, then keeps their pick in `localStorage`; the dark palette is the `[data-theme="dark"]` block in `tokens.css`. Without JavaScript the site is light and the button stays hidden. Bump `theme.js?v=` in every page when it changes. Styles: `public/tokens.css` (colours, type, spacing), `public/base.css` and `public/site.css`; bump `site.css?v=` in every page when any of them changes. Colours and fonts only through the tokens. Type is General Sans, served from `public/fonts/`. Those files are not in git: Fontshare’s license allows self-hosting but not redistribution, so `fonts.mjs` fetches them before each deploy and `wrangler dev` (`build.command` in `wrangler.jsonc`). If the fetch fails, the pages fall back to the system sans stack.

Screenshots are `public/shots/*.png`, 1280 x 800, captured from live myGCC with the extension, with the student’s details replaced in the page before capture (name and photo, classes, professors, rooms, advisor, major, chapel count, credits, and other students’ names in announcements and forums). Replace a file with a new capture of the same name and size. Never publish a screenshot with a real student’s details in it.

## Deploy
Cloudflare Workers Builds deploys on every push to `master` (connected). The setup, for reference:
1. Workers & Pages > Create > Import a repository > `aidanmccants/aBetterMyGCC`.
2. Project name `abettermygcc-site` (must match `name` in `wrangler.jsonc`).
3. Build settings: root directory `site`, build command empty, deploy command `npx wrangler deploy`, production branch `master`.
4. Build watch paths: include `site/*`, so extension-only pushes do not redeploy the site.
5. The custom domain comes from `routes` in `wrangler.jsonc` (`mccants.link` is already on this account).

Run locally: `cd site && npx wrangler dev`.

## Privacy policy
The policy text was moved here from aidanmccants.com/abettergcc/privacypolicy on 2026-12-08. Edit it here. When it changes what the extension collects or sends, change the effective date, `store/privacy-policy.html`, and the Chrome Web Store privacy answers (`store/CHROMEWEBSTORE.md`) together.
