const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const D = require('../scripts/dates.js');

test('dates: every theme and Wrapped window is found and in the Change dates workflow', () => {
  const rows = D.list();
  for (const [id, s, e] of rows) assert.ok(D.validDate(s) && D.validDate(e), `${id} has dates ${s} to ${e}`);
  const ids = rows.map((r) => r[0]);
  assert.ok(ids.includes('wrapped-fall') && ids.includes('wrapped-spring'));
  const yml = fs.readFileSync(path.join(__dirname, '../.github/workflows/dates.yml'), 'utf8');
  const options = /options: \[show dates, ([^\]]+)\]/.exec(yml)[1].split(',').map((s) => s.trim());
  assert.deepStrictEqual([...options].sort(), [...ids].sort());
});

test('dates: MM-DD must be a real day', () => {
  for (const ok of ['01-01', '02-29', '12-31']) assert.ok(D.validDate(ok), ok);
  for (const bad of ['', '1-01', '13-01', '02-30', '04-31', '00-10', '12-00', '12/01']) assert.ok(!D.validDate(bad), bad);
});
