#!/usr/bin/env node
// Lists or changes the yearly dates: holiday themes (themes/<id>/theme.json, holiday.start/end)
// and the Wrapped windows (AVAILABILITY in src/wrapped.js). Used by .github/workflows/dates.yml.
//
//   node scripts/dates.js                          list every date
//   node scripts/dates.js christmas-pixels 11-27 01-01
//   node scripts/dates.js wrapped-fall 12-01 01-09
//
// Dates are MM-DD, both days included, every year. An end before the start runs across New Year.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const WRAPPED = path.join(ROOT, 'src/wrapped.js');
// A Wrapped window is the AVAILABILITY line ending in "// <name>:".
const WINDOW = (name) => new RegExp(`(\\{ from: ')(\\d\\d-\\d\\d)(', until: ')(\\d\\d-\\d\\d)(' \\}, // ${name}:)`);
const WINDOWS = ['fall', 'spring'];

const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
function validDate(md) {
  const m = /^(\d\d)-(\d\d)$/.exec(md || '');
  return !!m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= DAYS[+m[1] - 1];
}

function holidayThemes() {
  const { themes } = JSON.parse(fs.readFileSync(path.join(ROOT, 'themes/index.json'), 'utf8'));
  return themes.map((id) => {
    const file = path.join(ROOT, 'themes', id, 'theme.json');
    return { id, file, theme: JSON.parse(fs.readFileSync(file, 'utf8')) };
  }).filter((t) => t.theme.type === 'holiday');
}

function list() {
  const src = fs.readFileSync(WRAPPED, 'utf8');
  const rows = [
    ...holidayThemes().map((t) => [t.id, t.theme.holiday.start, t.theme.holiday.end]),
    ...WINDOWS.map((w) => { const m = WINDOW(w).exec(src); return ['wrapped-' + w, m ? m[2] : '?', m ? m[4] : '?']; }),
  ];
  return rows;
}

function set(target, start, end) {
  for (const [label, d] of [['start', start], ['end', end]]) {
    if (!validDate(d)) throw new Error(`${label} must be a real date as MM-DD (got "${d || ''}")`);
  }
  if (target.startsWith('wrapped-')) {
    const name = target.slice('wrapped-'.length);
    if (!WINDOWS.includes(name)) throw new Error(`unknown Wrapped window "${name}" (${WINDOWS.join(', ')})`);
    const src = fs.readFileSync(WRAPPED, 'utf8');
    if (!WINDOW(name).test(src)) throw new Error(`the ${name} line in AVAILABILITY (src/wrapped.js) was not found`);
    fs.writeFileSync(WRAPPED, src.replace(WINDOW(name), `$1${start}$3${end}$5`));
    return;
  }
  const t = holidayThemes().find((x) => x.id === target);
  if (!t) throw new Error(`"${target}" is not a holiday theme or Wrapped window. Choices: ${list().map((r) => r[0]).join(', ')}`);
  t.theme.holiday.start = start;
  t.theme.holiday.end = end;
  fs.writeFileSync(t.file, JSON.stringify(t.theme, null, 2) + '\n');
}

if (require.main === module) {
  const [target, start, end] = process.argv.slice(2);
  try {
    if (target) {
      const before = list().find((r) => r[0] === target);
      set(target, start, end);
      console.log(`${target}: ${before ? `${before[1]} to ${before[2]}` : '?'} -> ${start} to ${end}`);
    } else {
      for (const [id, s, e] of list()) console.log(`${id.padEnd(18)} ${s} to ${e}`);
    }
  } catch (e) {
    console.error('dates: ' + e.message);
    process.exit(1);
  }
}

module.exports = { list, set, validDate };
