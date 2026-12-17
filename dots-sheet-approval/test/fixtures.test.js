'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeWorld, S, N } = require('./helpers/fakes.js');

const fx = (...p) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', ...p), 'utf8'));

test('fixture target baseline + valid proposal flow end-to-end (mock)', () => {
  const w = makeWorld();
  const base = fx('target-baseline.json');
  for (const [k, v] of Object.entries(base)) if (!k.startsWith('_')) w.setCell(k, v);
  const v = w.engine.submit(w.auth, fx('proposal-valid.json'));
  assert.equal(v.status, 'PENDING');
  const r = w.engine.decide(w.ctx(w.reviewer), v.proposalId, 'APPROVE', v.payloadSeal);
  assert.equal(r.status, 'APPLIED');
  assert.deepEqual(w.grid.get('C3'), N(5));
});

for (const f of fs.readdirSync(path.join(__dirname, '..', 'fixtures', 'invalid')).filter((x) => x.endsWith('.json'))) {
  test('invalid fixture is rejected with its expected code: ' + f, () => {
    const body = fx('invalid', f);
    const expect = body._expect; delete body._expect;
    const w = makeWorld();
    try { w.engine.submit(w.auth, body); assert.fail('should have been rejected'); }
    catch (e) { assert.equal(e.code, expect); }
    assert.equal(w.proposals.size, 0);
  });
}

test('example config/registry contain no real-looking secrets or emails', () => {
  const txt = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'registry.example.json'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'config.example.json'), 'utf8');
  assert.ok(!/@favor\.church/i.test(txt));
  assert.ok(!/[A-Za-z0-9_-]{40,}/.test(txt.replace(/SYNTHETIC_WORKBOOK_ID_REPLACE_AT_STAGE_A/g, '')));
});
