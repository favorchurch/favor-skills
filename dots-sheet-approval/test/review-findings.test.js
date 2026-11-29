'use strict';
// Regression tests for findings from the independent adversarial review (see docs/handoff.md).
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeWorld, proposalBody, WB, S, N, EMPTY } = require('./helpers/fakes.js');
const { ERR, STATUS } = require('../src/engine.js');

const code = (fn) => { try { fn(); } catch (e) { return e.code || 'NON_APPROVAL_ERROR:' + e.message; } return 'NO_ERROR'; };
const submit = (w, over) => w.engine.submit(w.auth, proposalBody(w, over));
const approve = (w, v, email) => w.engine.decide(w.ctx(email || w.reviewer), v.proposalId, 'APPROVE', v.payloadSeal);
const one = (p) => [{ range: 'B2', expected: [[S('Old title')]], proposed: [[p]] }];

test('F1: intent without a durable APPLYING state does not exempt an expired proposal from expiry', () => {
  const w = makeWorld();
  const v = submit(w);
  let n = 0; const put = w.ports.store.putProposal;
  w.ports.store.putProposal = (rec) => { if (rec.status === STATUS.APPLYING) throw new Error('store down'); return put(rec); };
  assert.notEqual(code(() => approve(w, v)), 'NO_ERROR');
  assert.equal(w.writes.length, 0);
  assert.ok(w.auditLog.some((e) => e.event === 'apply_intent')); // orphan intent exists
  w.ports.store.putProposal = put;
  w.now = Date.parse('2026-12-20T00:00:00+08:00'); // far past usefulThrough
  assert.equal(code(() => w.engine.retryApply(w.ctx(w.reviewer), v.proposalId)), ERR.PROPOSAL_EXPIRED);
  assert.equal(w.writes.length, 0);
  assert.deepEqual(w.grid.get('B2'), S('Old title'));
});

test('F2: strings Sheets would coerce, or invisible characters, are refused', () => {
  const w = makeWorld(); let i = 0;
  const bad = ['007', 'TRUE', 'false', '1/2/2026', '10%', '$5.00', '12:30', "'quoted", ' padded', 'trail ', 'zero​width', 'bidi‮evil', 'new\nline', ' nbsp'];
  for (const b of bad) {
    const c = code(() => submit(w, { clientRequestId: 'req-bad-' + (i++) + '-xx', changes: one(S(b)) }));
    assert.equal(c, ERR.INVALID_PROPOSAL, JSON.stringify(b) + ' -> ' + c);
  }
  assert.equal(code(() => submit(w, { clientRequestId: 'req-empty-0001', changes: one(S('')) })), ERR.INVALID_PROPOSAL);
  assert.equal(code(() => submit(w, { clientRequestId: 'req-empty-0002', changes: one(EMPTY) })), 'NO_ERROR'); // typed empty is the right way
  for (const good of ['Group A', 'Title 2026 draft', 'v2 release notes']) {
    assert.equal(code(() => submit(w, { clientRequestId: 'req-good-' + (i++) + '-xx', changes: one(S(good)) })), 'NO_ERROR', good);
  }
  assert.equal(code(() => submit(w, { clientRequestId: 'req-bad-reason1', reason: 'looks‮fine' })), ERR.INVALID_PROPOSAL);
  assert.equal(code(() => submit(w, { clientRequestId: 'req-bad-source1', source: 'a\nb' })), ERR.INVALID_PROPOSAL);
});

test('F4: audit tail truncation is detected via the external anchor', () => {
  const w = makeWorld();
  const v = submit(w); approve(w, v);
  assert.equal(w.engine.verifyAuditChain(), 4);
  w.auditLog.splice(2, 2); // drop apply_intent + apply_completed
  assert.equal(code(() => w.engine.verifyAuditChain()), ERR.AUDIT_INTEGRITY_FAILED);
});

test('F4b: anchor ahead by one pending append (anchor ok, append failed) does not brick the log', () => {
  const w = makeWorld();
  submit(w);
  const origAppend = w.ports.audit.append;
  w.ports.audit.append = () => { throw new Error('audit down'); };
  assert.equal(code(() => submit(w, { clientRequestId: 'req-second-001' })), ERR.AUDIT_UNAVAILABLE);
  w.ports.audit.append = origAppend;
  assert.equal(w.engine.verifyAuditChain(), 1);
  submit(w, { clientRequestId: 'req-third-0001' }); // next append reuses the seq cleanly
  assert.equal(w.engine.verifyAuditChain(), 2);
});

test('F5: a security block after a partial write is reported as FAILED/RECONCILIATION_REQUIRED, not a clean block', () => {
  const w = makeWorld();
  const v = submit(w, { changes: [{ range: 'B2:C2', expected: [[S('Old title'), N(10)]], proposed: [[S('A'), N(11)]] }] });
  w.failures.writeAfterFirstCell = true;
  assert.equal(code(() => approve(w, v)), ERR.WRITE_FAILED);
  w.failures.writeAfterFirstCell = false;
  w.registry.reviewers[w.reviewer].status = 'revoked';
  w.registry.reviewers['r2@favor.example'] = { status: 'active', workbooks: [WB] };
  assert.equal(code(() => w.engine.retryApply(w.ctx('r2@favor.example'), v.proposalId)), ERR.RECONCILIATION_REQUIRED);
  assert.equal(w.proposals.get(v.proposalId).status, STATUS.FAILED);
});

test('F6b: relayedBy is sealed in the payload and blocks that human from approving', () => {
  const w = makeWorld();
  const v = w.engine.submit({ method: 'verified_operator', verifiedEmail: 'operator@favor.example' }, proposalBody(w));
  assert.equal(w.proposals.get(v.proposalId).payload.relayedBy, 'operator@favor.example');
  w.registry.submitters[0].operatorEmails = []; // registry drift: operator no longer listed
  assert.equal(code(() => approve(w, v, 'operator@favor.example')), ERR.SELF_APPROVAL_DENIED);
  assert.equal(w.writes.length, 0);
});

test('F6c: a proposal whose submitter is missing from the registry cannot be decided', () => {
  const w = makeWorld();
  const v = submit(w);
  w.registry.submitters = [];
  assert.equal(code(() => approve(w, v)), ERR.SUBMITTER_NOT_AUTHORIZED);
  assert.equal(w.approvals.size, 0);
});

test('CONFLICT proposals cannot be re-approved; a fresh proposal is required', () => {
  const w = makeWorld();
  const v = submit(w);
  w.setCell('B2', S('edit'));
  assert.equal(code(() => approve(w, v)), ERR.TARGET_CONFLICT);
  w.setCell('B2', S('Old title')); // value reverts
  assert.equal(code(() => approve(w, v)), ERR.INVALID_STATE);
  assert.equal(w.writes.length, 0);
});

test('F9: formulas cannot reference other tabs (store tabs) even when formulas are enabled', () => {
  const w = makeWorld({ allowFormulas: true });
  const f = (v) => one({ t: 'formula', v });
  assert.equal(code(() => submit(w, { changes: f('=Approvals!B2') })), ERR.FORMULA_NOT_ALLOWED);
  assert.equal(code(() => submit(w, { clientRequestId: 'req-formula-02', changes: f("='Audit'!B2") })), ERR.FORMULA_NOT_ALLOWED);
  assert.equal(code(() => submit(w, { clientRequestId: 'req-formula-03', changes: f('=SUM(C2:C5)') })), 'NO_ERROR');
});

test('usefulThrough rejects impossible calendar dates', () => {
  const w = makeWorld();
  assert.equal(code(() => submit(w, { usefulThrough: '2026-12-32T10:00:00+08:00' })), ERR.USEFUL_THROUGH_INVALID);
  assert.equal(code(() => submit(w, { clientRequestId: 'req-feb30-0001', usefulThrough: '2027-02-30T10:00:00+08:00' })), ERR.USEFUL_THROUGH_INVALID);
});

test('store failure while recording a decision leaves a consistent, non-applied state', () => {
  const w = makeWorld();
  const v = submit(w);
  w.failures.storePut = true;
  assert.notEqual(code(() => approve(w, v)), 'NO_ERROR');
  w.failures.storePut = false;
  assert.equal(w.writes.length, 0);
  assert.equal(w.proposals.get(v.proposalId).status, STATUS.PENDING);
  assert.deepEqual(w.grid.get('B2'), S('Old title'));
});
