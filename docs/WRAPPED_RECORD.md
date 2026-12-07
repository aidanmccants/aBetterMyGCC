# The Wrapped record: format and decoding

For anyone building the site that opens a shared GCC Wrapped link ("Compare online").
The extension makes the link from the "Share & compare your stats online" button on the last card; the site is
https://gccwrapped.mccants.link (repository aidanmccants/gccWrappedSocialSite).

## What the record is

Every number in GCC Wrapped is worked out from one JSON object, the **record**. The
extension builds it from the student's myGCC data (`GCCXWrappedStats.record()` in
`src/wrapped-stats.js`), saves it as `wrappedRecord` in `chrome.storage.local`, and draws
every card, guess and share image from it alone. `GCCXWrapped.record()` returns the current
one from the page console.

`compute(record)` reads nothing but the record: no clock, no random numbers, no network.
So a site that has the record and the same `wrapped-stats.js` gets the same numbers the
student saw, on any machine.

## Format (version 1)

```json
{
  "version": 1,
  "student": { "first": "Jordan" },
  "term": {
    "label": "FALL '26",
    "start": "2026-08-24",
    "end": "2026-12-09",
    "breaks": [["2026-09-07", "2026-09-07"], ["2026-10-15", "2026-10-18"]],
    "asOf": "2026-12-04",
    "calendar": "registrar"
  },
  "classes": [
    { "code": "ECON 201 A", "credits": 3, "days": [1, 3, 5], "start": 480, "end": 530,
      "room": "HAL 103", "instructor": "Penwright, Dr. Tomas" },
    { "code": "COMP 141 L", "credits": 0, "days": [5], "start": 780, "end": 890,
      "room": "STEM 216", "instructor": "Underhill, Dr. Grace; Penwright, Dr. Tomas" }
  ],
  "courses": [
    { "code": "ECON 201 A", "credits": 3, "online": false, "instructor": "Penwright, Dr. Tomas" },
    { "code": "WRIT 101 Z", "credits": 3, "online": true, "instructor": "Ashby, Prof. Lena" }
  ],
  "classLevel": "Sophomore",
  "chapel": { "attended": 14, "required": 16 },
  "credits": { "earned": 61, "inProgress": 15, "required": 128 },
  "home": "HI",
  "semester": null,
  "account": "Qm9vbXNoYWthbGFrYWxh0w"
}
```

`account` is a random 16-byte ID (base64url, 22 characters) made once per browser and
kept as `wrappedAccount` in `chrome.storage.local`. It is the site's account key. Optional
`student.last` is the last word of the myGCC welcome-bar name plus any surname particles before it (so "Van Dyke" stays whole and a middle name is left out); `student.lastInitial` is the first letter of its last word. The site shows the student as "First L.", "First Last" or a random name, as they pick.

| Field | Type | Meaning |
|---|---|---|
| `version` | integer | Format version. `1` today. A decoder must refuse versions it does not know. |
| `student.first` | string | First name, or `"Student"` when unknown. Optional `classYear` (number). |
| `term.label` | string | `"FALL 'yy"` or `"SPRING 'yy"`. |
| `term.start`, `term.end` | `YYYY-MM-DD` | First and last day of classes (finals left out). |
| `term.breaks` | `[[from, to], ...]` | Days without classes, both ends included. |
| `term.asOf` | `YYYY-MM-DD` | The date the term is measured on (how far through the term, chapel pace). |
| `term.calendar` | string | Where the dates came from. Informational only; `compute` does not read it. |
| `classes[]` | array | One entry per weekly meeting pattern. A course with a lecture and a lab has two. |
| `classes[].code` | string | Course code with section, e.g. `"COMP 141 A"`. |
| `classes[].credits` | number | Credits on the first meeting of a course, `0` on the others (so credits are not counted twice). |
| `classes[].days` | array or string | Weekday numbers, `0` Sunday to `6` Saturday. Older records may hold a string such as `"MWF"` or `"TR"` (R is Thursday). |
| `classes[].start`, `.end` | number or string | Minutes after midnight (`480` is 8:00 AM). `"08:00"` is also accepted. |
| `classes[].room` | string | Room as myGCC prints it (`"HAL 103"`). The building is looked up from the first word, a registrar building code (`HH` is Hoyt Hall, `SH` is Smith Hall, `PFAC` the Pew Fine Arts Center). |
| `classes[].instructor` | string | `"Last, Title First"`, several joined with `"; "`. Empty when none is listed. `Staff` and `TBA` are ignored. |
| `courses[]` | array | One entry per course, including online courses (which have no `classes` entries). |
| `courses[].online` | boolean | No meeting times. Counted as credits x 50 minutes a week for the professor card. |
| `classLevel` | string or null | `"Freshman"`, `"Sophomore"`, `"Junior"` or `"Senior"`, from the degree audit. |
| `chapel` | object or null | `attended` and `required`. `missing: true` when there was no chapel record. |
| `credits` | object or null | `earned` before this term, `inProgress` this term, `required` for the degree. |
| `home` | string or null | Residence hall code from `src/campus-map.js` (a place with `kind: "home"`, e.g. `"HI"` for Hicks Hall), picked on the walking card. Records made before 2026-12-05 may carry the old names (`HICKS`, `MAP`, ...); `compute` reads them as the registrar codes. |
| `semester` | integer or null | 1 to 8 when the student picked it on the time card; otherwise estimated from credits. |
| `next` | object, optional | Next term's courses, from the schedule page's next fall or spring term. Left out when there is none or nothing is registered yet. `compute` does not read it. |
| `next.label` | string | `"SPRING 'yy"` or `"FALL 'yy"`, always after `term.label`. |
| `next.start`, `next.end` | `YYYY-MM-DD` | First and last day of classes, from the same calendar as `term`. |
| `next.courses[]` | array | Up to 15: `code`, `title`, `credits`, `online`, `instructor`, and `meetings` (`[{ days, start, end, room }]`, the same forms as `classes[]`). |

The site keeps only `next.courses[].code`, `.title` and `.credits` (with `next.label`); the
meeting times, rooms and instructors in `next` are thrown away like this term's.

Unknown fields should be ignored, not rejected: later versions may add some.

## Link format (decided)

```
https://gccwrapped.mccants.link/w#w1.<release>.<payload>.<sig>
```

- `w1` names this encoding, so it can change later without breaking old links.
- `<release>` is the extension release that made the link: `manifest.json` `version`,
  for example `1.2.3`. The site uses it to pick the matching copy of the math (below).
- `<payload>` is the record, encoded as:

1. `JSON.stringify(record)`
2. UTF-8 bytes
3. raw DEFLATE (no zlib or gzip header)
4. base64url, no `=` padding

`<sig>` is HMAC-SHA256 over `w1.<release>.<payload>`, first 16 bytes, base64url (22
characters). The key is `link-key.json` at the extension's root (`{ "key": "..." }`): it is
never committed, `scripts/pack.js` adds it to the zip, and the background worker is the
only code that reads it (`wrapped-link` message). The site holds the same key as the
Worker secret `LINK_KEY`. Anyone can unpack an extension and read the key, so the signature
only stops casual link editing; the site also checks every value for sanity.

Example: `https://mysite.com/w#w1.1.2.3.fVPLbtswEPyVgOfCECX...`

Typical sizes, measured on test records: 4 classes give about 550 characters, 6 classes
about 750. That is comfortably inside URL limits; 2,000 characters is a safe ceiling to
design for.

**The payload goes after `#`, never in the path or query.** A browser does not send the part after `#`
to the server, so the record never lands in server logs, analytics or a proxy's records.
The page decodes it in the browser. `https://mysite.com/<payload>` would send the student's
whole schedule to the server on every visit.

### Encoding (browser, for the extension later)

```js
async function encodeRecord(record, release = chrome.runtime.getManifest().version) {
  const bytes = new TextEncoder().encode(JSON.stringify(record));
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const packed = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = '';
  packed.forEach((b) => { bin += String.fromCharCode(b); });
  return `w1.${release}.${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}
```

### Decoding (browser)

```js
const MAX_PAYLOAD = 8 * 1024;    // characters in the link
const MAX_JSON = 64 * 1024;      // bytes after inflating

async function decodeRecord(hash) {
  const m = /^#?w1\.(\d+\.\d+\.\d+)\.([A-Za-z0-9_-]+)$/.exec(hash);
  if (!m || m[2].length > MAX_PAYLOAD) throw new Error('Not a Wrapped link.');
  const release = m[1];
  const b64 = m[2].replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  // Read in chunks and stop early: a small link must not inflate into something huge.
  const reader = stream.getReader(); const parts = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_JSON) { reader.cancel(); throw new Error('Link too large.'); }
    parts.push(value);
  }
  const record = JSON.parse(new TextDecoder().decode(await new Blob(parts).arrayBuffer()));
  if (!record || record.version !== 1 || !Array.isArray(record.classes)) throw new Error('Unknown Wrapped version.');
  return { release, record };
}

const { release, record } = await decodeRecord(location.hash);
```

### Decoding (Node, for tests or a server-side preview image)

```js
const zlib = require('zlib');
const [, release, data] = /^w1\.(\d+\.\d+\.\d+)\.(.+)$/.exec(payload);
const b64 = data.replace(/-/g, '+').replace(/_/g, '/');
const json = zlib.inflateRawSync(Buffer.from(b64, 'base64'), { maxOutputLength: 64 * 1024 }).toString('utf8');
const record = JSON.parse(json);
```

## Turning a record into the numbers

Do not rewrite the math. Load the extension's own two files, in this order, and call
`compute`:

```html
<script src="campus-map.js"></script>    <!-- sets window.GCCXCampusMap -->
<script src="wrapped-stats.js"></script> <!-- sets window.GCCXWrappedStats -->
<script>
  const s = GCCXWrappedStats.compute(record);
  // s.hours.total, s.buildings.top, s.faculty.top, s.marathon.miles, s.chapel.tier,
  // s.build.percentDone, s.pain.score, s.pain.band, ...
</script>
```

In Node: `const W = require('./wrapped-stats.js'); W.compute(record)` (it finds
`campus-map.js` beside it).

Both files are plain scripts with no dependencies and no DOM use.

**Keep a copy per release (decided).** The math can change between releases (a new
building alias, a fix to the pain index), so the same record can give slightly different
numbers under a newer copy. The site keeps each release's two files and loads the pair
named in the link:

```
/releases/1.2.3/campus-map.js
/releases/1.2.3/wrapped-stats.js
```

Add a folder for every extension release, copied from that release's `src/`. A link
from a release the site does not have yet uses the newest folder older than it and says
"Numbers may differ slightly from the extension." A link with no folder at or below its
release is refused.

When comparing two students made with different releases, compute each with its own
release's files. The two files set `window.GCCXCampusMap` and `window.GCCXWrappedStats`, so
two releases cannot be loaded into the same page side by side: run each release in its
own Web Worker (`importScripts` both files, `compute`, post the result back), or compute
one, keep the result, then load the other.

The output shape is easiest to read by running `compute` on a record and printing it;
`tests/wrapped.test.js` shows what each part means.

## Comparing two students

`compute` each record and compare the fields. Things that compare fairly across students:
hours in class, walking miles, pain index score, chapel attended against required,
degree percent. Primary building and most-seen professor are names, so "same" or
"different" is the only comparison.

## Rules for the site

- **The record is untrusted input.** Anyone can type a link. Check `version`, cap the
  sizes as above, and treat every string (name, course code, room, instructor) as text:
  set it with `textContent` or escape it before `innerHTML`. Never `eval` it.
- **It is personal data.** A record holds the student's first name, every course, room,
  meeting time and instructor. Anyone with the link can see where the student is at what
  time each week. Say so next to the "Compare online" button, keep the payload after `#`,
  and do not store records on the server.
- If a shorter or less revealing link is wanted later, a share-only record could leave out
  rooms, times and instructor names and carry the computed summary instead. That needs a
  second format (`w2.`), since `compute` cannot run on it.

## Installed check

The manifest is listed in `web_accessible_resources` for https://gccwrapped.mccants.link only, so that site can fetch `chrome-extension://<store id>/manifest.json` to tell whether the extension is installed and which version. It reads nothing else and needs no permission.
