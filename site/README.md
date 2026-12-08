# abettermygcc.mccants.link

The extension's home page and privacy policy. A Cloudflare Worker with static files only (`public/`), no Worker script. It is not part of the extension: `scripts/pack.js` zips only `manifest.json src options popup logs icons themes demo`.

| Path | File |
|---|---|
| `/` | `public/index.html` |
| `/privacy` | `public/privacy.html` (`/privacy.html`, `/privacypolicy` and `/privacy-policy` redirect here) |
| `/chrome`, `/firefox` | redirects to the store pages (`public/_redirects`) |
| anything else | `public/404.html` |

`public/_headers` sets a strict CSP: no inline `<style>` or `<script>`, no outside fonts or images. Put styles in `public/site.css` and bump its `?v=` in every page when it changes.

## Deploy
Cloudflare Workers Builds deploys on every push to `master`. One-time setup in the Cloudflare dashboard:
1. Workers & Pages > Create > Import a repository > `aidanmccants/aBetterMyGCC`.
2. Project name `abettermygcc-site` (must match `name` in `wrangler.jsonc`).
3. Build settings: root directory `site`, build command empty, deploy command `npx wrangler deploy`, production branch `master`.
4. Build watch paths: include `site/*`, so extension-only pushes do not redeploy the site.
5. The custom domain comes from `routes` in `wrangler.jsonc` (`mccants.link` is already on this account).

Run locally: `cd site && npx wrangler dev`.

## Privacy policy
The policy text was moved here from aidanmccants.com/abettergcc/privacypolicy on 2026-12-08. Edit it here. When it changes what the extension collects or sends, change the effective date, `store/privacy-policy.html`, and the Chrome Web Store privacy answers (`store/CHROMEWEBSTORE.md`) together.
