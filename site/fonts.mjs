// Fetches General Sans (400, 500, 600) from Fontshare into public/fonts/ before each
// deploy and `wrangler dev` (build.command in wrangler.jsonc).
// The files are not in git: Fontshare's license (ITF FFL) allows self-hosting them on
// our own site but not redistributing them, which includes a public repository.
// If Fontshare cannot be reached, the build goes on and the pages use system fonts.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('./public/fonts/', import.meta.url));
const CSS = 'https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600&display=swap';
const WEIGHTS = ['400', '500', '600'];
const file = (w) => `${OUT}GeneralSans-${w}.woff2`;

async function have() {
  try { await Promise.all(WEIGHTS.map((w) => access(file(w)))); return true; } catch { return false; }
}

try {
  if (await have()) {
    console.log('fonts: General Sans already in public/fonts');
  } else {
    const css = await (await fetch(CSS)).text();
    const faces = [...css.matchAll(/@font-face\s*{([^}]*)}/g)].map((m) => m[1]);
    await mkdir(OUT, { recursive: true });
    for (const w of WEIGHTS) {
      const face = faces.find((f) => new RegExp(`font-weight:\\s*${w}\\b`).test(f));
      const url = face && face.match(/url\('([^']+\.woff2)'\)/)?.[1];
      if (!url) throw new Error(`no woff2 for weight ${w}`);
      const res = await fetch(url.startsWith('//') ? 'https:' + url : url);
      if (!res.ok) throw new Error(`${res.status} for weight ${w}`);
      await writeFile(file(w), Buffer.from(await res.arrayBuffer()));
    }
    console.log('fonts: fetched General Sans 400, 500, 600 from Fontshare');
  }
} catch (e) {
  console.warn(`fonts: could not fetch General Sans (${e.message}); the site will use system fonts`);
}
