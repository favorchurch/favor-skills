'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeWorld, proposalBody, WB, SHEET, T0, DOT_TOKEN, S, N, EMPTY } = require('./helpers/fakes.js');
const { ERR, STATUS } = require('../src/engine.js');

const code = (fn) => { try { fn(); } catch (e) { return e.code || 'NON_APPROVAL_ERROR:' + e.message; } return 'NO_ERROR'; };
const submit = (w, over) => w.engine.submit(w.auth, proposalBody(w, over));
const approve = (w, v, email) => w.engine.decide(w.ctx(email || w.reviewer), v.proposalId, 'APPROVE', v.payloadSeal);
const cell = (w, a1) => w.grid.get(a1);

// ---------- submission ----------
test('valid submission: PENDING, no target write', () => {
  const w = makeWorld();
  const v = submit(w);
  assert.equal(v.status, STATUS.PENDING);
  assert.equal(w.writes.length, 0);
  assert.deepEqual(cell(w, 'B2'), S('Old title'));
  assert.equal(v.timezone, 'Asia/Manila');
  assert.match(v.usefulThrough, /\+08:00$/);
  assert.equal(w.auditLog[0].event, 'proposal_submitted');
});

test('submitter identity comes from authentication, never from the body', () => {
  const w = makeWorld();
  assert.equal(code(() => submit(w, { submitter: 'admin' })), ERR.INVALID_PROPOSAL);
  assert.equal(code(() => submit(w, { proposalId: 'prop_x', status: 'APPROVED' })), ERR.INVALID_PROPOSAL);
  const v = submit(w);
  assert.equal(w.proposals.get(v.proposalId).payload.submitter, 'dots-shared');
});

test('unauthenticated / bad credential is rejected', () => {
  const w = makeWorld();
  assert.equal(code(() => w.engine.submit({ method: 'bearer', credential: 'x'.repeat(40) }, proposalBody(w))), ERR.UNAUTHENTICATED);
  assert.equal(code(() => w.engine.submit(null, proposalBody(w))), ERR.UNAUTHENTICATED);
  assert.equal(code(() => w.engine.submit({ method: 'verified_operator', verifiedEmail: '' }, proposalBody(w))), ERR.UNAUTHENTICATED);
});

test('revoked submitter: denied', () => {
  const w = makeWorld();
  w.registry.submitters[0].status = 'revoked';
  assert.equal(code(() => submit(w)), ERR.SUBMITTER_REVOKED);
  assert.equal(w.proposals.size, 0);
});

test('wrong workbook / sheet / range: denied', () => {
  const w = makeWorld();
  assert.equal(code(() => submit(w, { workbookId: 'wb_other' })), ERR.TARGET_NOT_ALLOWED);
  assert.equal(code(() => submit(w, { sheetId: '9999' })), ERR.TARGET_NOT_ALLOWED);
  assert.equal(code(() => submit(w, { changes: [{ range: 'A1', expected: [[EMPTY]], proposed: [[S('x')]] }] })), ERR.TARGET_NOT_ALLOWED);
  assert.equal(code(() => submit(w, { changes: [{ range: 'B2:E4', expected: Array(3).fill(Array(4).fill(EMPTY)), proposed: Array(3).fill(Array(4).fill(S('x'))) }] })), ERR.TARGET_NOT_ALLOWED);
  assert.equal(w.proposals.size, 0);
});

test('payload validation: size, formulas, injection, timestamps, no-op, overlap, shape', () => {
  const w = makeWorld();
  const one = (p) => [{ range: 'B2', expected: [[S('Old title')]], proposed: [[p]] }];
  assert.equal(code(() => submit(w, { reason: 'r'.repeat(501) })), ERR.PAYLOAD_TOO_LARGE);
  assert.equal(code(() => submit(w, { changes: one({ t: 'formula', v: '=1+1' }) })), ERR.FORMULA_NOT_ALLOWED);
  assert.equal(code(() => submit(w, { changes: one(S('=HYPERLINK("x")')) })), ERR.FORMULA_NOT_ALLOWED);
  assert.equal(code(() => submit(w, { changes: one(S('+cmd')) })), ERR.FORMULA_NOT_ALLOWED);
  assert.equal(code(() => submit(w, { changes: one(S('same')) , })), 'NO_ERROR'); // control: plain string is fine
  assert.equal(code(() => submit(w, { clientRequestId: 'req-00000002', changes: [{ range: 'B2', expected: [[S('Old title')]], proposed: [[S('Old title')]] }] })), ERR.INVALID_PROPOSAL);
  assert.equal(code(() => submit(w, { clientRequestId: 'req-00000003', usefulThrough: '2026-12-05T10:00:00Z' })), ERR.USEFUL_THROUGH_INVALID);
  assert.equal(code(() => submit(w, { clientRequestId: 'req-00000004', usefulThrough: '2026-11-30T10:00:00+08:00' })), ERR.USEFUL_THROUGH_INVALID);
  assert.equal(code(() => submit(w, { clientRequestId: 'req-00000005', usefulThrough: '2027-06-01T10:00:00+08:00' })), ERR.USEFUL_THROUGH_INVALID);
  assert.equal(code(() => submit(w, { clientRequestId: 'req-00000006', changes: [{ range: 'B2:C2', expected: [[S('a')]], proposed: [[S('b')]] }] })), ERR.INVALID_PROPOSAL);
  assert.equal(code(() => submit(w, { clientRequestId: 'req-00000007', changes: [
    { range: 'B2:C2', expected: [[S('Old title'), N(10)]], proposed: [[S('a'), N(1)]] },
    { range: 'C2', expected: [[N(10)]], proposed: [[N(2)]] }] })), ERR.INVALID_PROPOSAL);
  assert.equal(code(() => submit(w, { clientRequestId: 'req-00000008', changes: [{ range: 'B2', expected: [[{ t: 'number', v: NaN }]], proposed: [[S('x')]] }] })), ERR.INVALID_PROPOSAL);
});

test('formulas allowed only when enabled, and IMPORT* stays denied', () => {
  const w = makeWorld({ allowFormulas: true });
  const f = (v) => [{ range: 'B2', expected: [[S('Old title')]], proposed: [[{ t: 'formula', v }]] }];
  assert.equal(code(() => submit(w, { changes: f('=SUM(C2:C5)') })), 'NO_ERROR');
  assert.equal(code(() => submit(w, { clientRequestId: 'req-00000009', changes: f('=IMPORTRANGE("a","b")') })), ERR.FORMULA_NOT_ALLOWED);
});

test('duplicate request is idempotent; same key different payload conflicts', () => {
  const w = makeWorld();
  const a = submit(w), b = submit(w);
  assert.equal(b.proposalId, a.proposalId); assert.equal(b.duplicate, true);
  assert.equal(w.proposals.size, 1);
  assert.equal(code(() => submit(w, { reason: 'different reason' })), ERR.IDEMPOTENCY_CONFLICT);
});

// ---------- status visibility ----------
test('status visible only to the owning submitter; other proposals are NOT_FOUND', () => {
  const w = makeWorld();
  const v = submit(w);
  assert.equal(w.engine.getStatus(w.auth, v.proposalId).status, STATUS.PENDING);
  w.registry.submitters.push({ id: 'rockbot', status: 'active', credentialSeal: require('./helpers/fakes.js').hm('cred:' + 'other-credential-0123456789-abcdefg'), workbooks: [WB], authMethods: ['bearer'] });
  const other = { method: 'bearer', credential: 'other-credential-0123456789-abcdefg' };
  assert.equal(code(() => w.engine.getStatus(other, v.proposalId)), ERR.NOT_FOUND);
  assert.equal(code(() => w.engine.getStatus(w.auth, 'prop_nope')), ERR.NOT_FOUND);
  const view = w.engine.getStatus(w.auth, v.proposalId);
  assert.equal(view.reviewer, undefined); assert.equal(view.changes, undefined);
});

// ---------- decisions ----------
test('valid human approval applies exact cells only, with audit + read-back', () => {
  const w = makeWorld();
  w.setCell('D5', S('untouched'));
  const v = submit(w);
  const r = approve(w, v);
  assert.equal(r.status, STATUS.APPLIED); assert.equal(r.applied, true);
  assert.deepEqual(cell(w, 'B2'), S('New title'));
  assert.deepEqual(cell(w, 'C2'), N(10));
  assert.deepEqual(cell(w, 'D5'), S('untouched'));
  const events = w.auditLog.map((e) => e.event);
  assert.deepEqual(events, ['proposal_submitted', 'proposal_approved', 'apply_intent', 'apply_completed']);
  assert.equal(w.engine.verifyAuditChain(), 4);
  assert.equal(w.proposals.get(v.proposalId).reviewer, 'reviewer@favor.example');
});

test('intent is persisted BEFORE the write', () => {
  const w = makeWorld();
  const v = submit(w);
  w.hooks.beforeWrite = () => assert.ok(w.auditLog.some((e) => e.event === 'apply_intent'), 'intent must precede write');
  assert.equal(approve(w, v).status, STATUS.APPLIED);
});

test('human rejection: REJECTED, no write', () => {
  const w = makeWorld();
  const v = submit(w);
  const r = w.engine.decide(w.ctx(w.reviewer), v.proposalId, 'REJECT', v.payloadSeal);
  assert.equal(r.status, STATUS.REJECTED);
  assert.equal(w.writes.length, 0);
  assert.equal(code(() => approve(w, v)), ERR.INVALID_STATE);
});

test('expired proposal: no write, retained in history', () => {
  const w = makeWorld();
  const v = submit(w);
  w.now = Date.parse('2026-12-06T00:00:00+08:00');
  assert.equal(w.engine.getStatus(w.auth, v.proposalId).status, STATUS.EXPIRED);
  assert.equal(code(() => approve(w, v)), ERR.PROPOSAL_EXPIRED);
  assert.equal(w.writes.length, 0);
  assert.equal(w.proposals.get(v.proposalId).status, STATUS.EXPIRED);
  assert.ok(w.proposals.has(v.proposalId));
});

test('expireDue persists EXPIRED without any write or reminder', () => {
  const w = makeWorld();
  const v = submit(w);
  w.now = Date.parse('2026-12-06T00:00:00+08:00');
  assert.deepEqual(w.engine.expireDue(), { expired: 1 });
  assert.equal(w.proposals.get(v.proposalId).status, STATUS.EXPIRED);
  assert.equal(w.writes.length, 0);
});

test('changed target cell at decision time: CONFLICT, fresh proposal required, no write', () => {
  const w = makeWorld();
  const v = submit(w);
  w.setCell('B2', S('Human edit'));
  assert.equal(code(() => approve(w, v)), ERR.TARGET_CONFLICT);
  assert.equal(w.proposals.get(v.proposalId).status, STATUS.CONFLICT);
  assert.deepEqual(cell(w, 'B2'), S('Human edit'));
  assert.equal(w.writes.length, 0);
  assert.equal(w.engine.getStatus(w.auth, v.proposalId).status, STATUS.CONFLICT);
});

test('target changed between approval and apply: CONFLICT, no overwrite', () => {
  const w = makeWorld({ applyEnabled: false });
  const v = submit(w);
  assert.equal(approve(w, v).status, STATUS.APPROVED);
  w.cfg.workbooks[WB].applyEnabled = true;
  w.setCell('B2', S('Changed after approval'));
  assert.equal(code(() => w.engine.retryApply(w.ctx(w.reviewer), v.proposalId)), ERR.TARGET_CONFLICT);
  assert.deepEqual(cell(w, 'B2'), S('Changed after approval'));
  assert.equal(w.writes.length, 0);
});

test('apply disabled (non-applying mode): approval recorded, target untouched', () => {
  const w = makeWorld({ applyEnabled: false });
  const v = submit(w);
  const r = approve(w, v);
  assert.equal(r.status, STATUS.APPROVED); assert.equal(r.applied, false); assert.equal(r.statusCode, ERR.APPLY_DISABLED);
  assert.equal(w.writes.length, 0);
  assert.equal(code(() => w.engine.retryApply(w.ctx(w.reviewer), v.proposalId)), ERR.APPLY_DISABLED);
});

// ---------- reviewer authorization ----------
test('unauthorized reviewer, missing identity, forged ctx: denied', () => {
  const w = makeWorld();
  const v = submit(w);
  assert.equal(code(() => w.engine.decide(w.ctx('stranger@favor.example'), v.proposalId, 'APPROVE', v.payloadSeal)), ERR.REVIEWER_NOT_AUTHORIZED);
  assert.equal(code(() => w.engine.decide(w.ctx(''), v.proposalId, 'APPROVE', v.payloadSeal)), ERR.REVIEWER_IDENTITY_MISSING);
  assert.equal(code(() => w.engine.decide(null, v.proposalId, 'APPROVE', v.payloadSeal)), ERR.REVIEWER_IDENTITY_MISSING);
  assert.equal(code(() => w.engine.decide({ source: 'request_body', verifiedEmail: w.reviewer }, v.proposalId, 'APPROVE', v.payloadSeal)), ERR.REVIEWER_IDENTITY_MISSING);
  assert.equal(code(() => w.engine.decide({ verifiedEmail: w.reviewer }, v.proposalId, 'APPROVE', v.payloadSeal)), ERR.REVIEWER_IDENTITY_MISSING);
  assert.equal(w.writes.length, 0);
});

test('admin who is not a registered reviewer cannot approve', () => {
  const w = makeWorld();
  const v = submit(w);
  assert.equal(code(() => w.engine.decide(w.ctx('admin@favor.example'), v.proposalId, 'APPROVE', v.payloadSeal)), ERR.REVIEWER_NOT_AUTHORIZED);
});

test('submitter (or its operator) attempting approval: denied', () => {
  const w = makeWorld();
  const v = submit(w);
  assert.equal(code(() => w.engine.decide(w.ctx('operator@favor.example'), v.proposalId, 'APPROVE', v.payloadSeal)), ERR.SELF_APPROVAL_DENIED);
  assert.equal(w.writes.length, 0);
});

test('revoked reviewer: denied at decision and blocks a later apply', () => {
  const w = makeWorld();
  const v = submit(w);
  w.registry.reviewers[w.reviewer].status = 'revoked';
  assert.equal(code(() => approve(w, v)), ERR.REVIEWER_REVOKED);

  const w2 = makeWorld({ applyEnabled: false });
  const v2 = submit(w2);
  approve(w2, v2);
  w2.cfg.workbooks[WB].applyEnabled = true;
  w2.registry.reviewers[w2.reviewer].status = 'revoked';
  w2.registry.reviewers['reviewer2@favor.example'] = { status: 'active', workbooks: [WB] };
  assert.equal(code(() => w2.engine.retryApply(w2.ctx('reviewer2@favor.example'), v2.proposalId)), ERR.REVIEWER_REVOKED);
  assert.equal(w2.proposals.get(v2.proposalId).status, STATUS.BLOCKED_SECURITY);
  assert.equal(w2.writes.length, 0);
});

test('stale review: approving a payload seal the reviewer did not see is refused', () => {
  const w = makeWorld();
  const v = submit(w);
  assert.equal(code(() => w.engine.decide(w.ctx(w.reviewer), v.proposalId, 'APPROVE', 'f'.repeat(64))), ERR.STALE_REVIEW);
});

// ---------- integrity ----------
test('altered proposal payload: refused at decision and at apply', () => {
  const w = makeWorld();
  const v = submit(w);
  w.proposals.get(v.proposalId).payload.changes[0].proposed[0][0] = S('Sneaky');
  assert.equal(code(() => approve(w, v)), ERR.INTEGRITY_FAILED);
  assert.equal(w.writes.length, 0);

  const w2 = makeWorld({ applyEnabled: false });
  const v2 = submit(w2);
  approve(w2, v2);
  w2.cfg.workbooks[WB].applyEnabled = true;
  w2.proposals.get(v2.proposalId).payload.changes[0].proposed[0][0] = S('Sneaky');
  assert.equal(code(() => w2.engine.retryApply(w2.ctx(w2.reviewer), v2.proposalId)), ERR.INTEGRITY_FAILED);
  assert.equal(w2.proposals.get(v2.proposalId).status, STATUS.BLOCKED_SECURITY);
  assert.equal(w2.writes.length, 0);
});

test('forged approval record or forged status cannot cause a write', () => {
  const w = makeWorld({ applyEnabled: false });
  const v = submit(w);
  // attacker with store access sets APPROVED and fabricates an approval without the HMAC key
  const rec = w.proposals.get(v.proposalId); rec.status = STATUS.APPROVED;
  w.approvals.set(v.proposalId, { proposalId: v.proposalId, payloadSeal: rec.payloadSeal, decision: 'APPROVE', reviewer: w.reviewer, decidedAtMs: T0, seal: 'a'.repeat(64) });
  w.cfg.workbooks[WB].applyEnabled = true;
  assert.equal(code(() => w.engine.retryApply(w.ctx(w.reviewer), v.proposalId)), ERR.APPROVAL_INVALID);
  assert.equal(w.writes.length, 0);
  assert.deepEqual(cell(w, 'B2'), S('Old title'));
});

test('missing approval record: apply blocked', () => {
  const w = makeWorld({ applyEnabled: false });
  const v = submit(w);
  w.proposals.get(v.proposalId).status = STATUS.APPROVED;
  w.cfg.workbooks[WB].applyEnabled = true;
  assert.equal(code(() => w.engine.retryApply(w.ctx(w.reviewer), v.proposalId)), ERR.APPROVAL_INVALID);
  assert.equal(w.writes.length, 0);
});

test('tampered audit chain blocks apply', () => {
  const w = makeWorld({ applyEnabled: false });
  const v = submit(w); approve(w, v);
  w.auditLog[0].data = { payloadSeal: 'tampered' };
  w.cfg.workbooks[WB].applyEnabled = true;
  assert.equal(code(() => w.engine.retryApply(w.ctx(w.reviewer), v.proposalId)), ERR.AUDIT_INTEGRITY_FAILED);
  assert.equal(w.writes.length, 0);
});

// ---------- audit availability ----------
test('unavailable audit store at submission: no proposal created', () => {
  const w = makeWorld();
  w.failures.audit = true;
  assert.equal(code(() => submit(w)), ERR.AUDIT_UNAVAILABLE);
  assert.equal(w.proposals.size, 0);
});

test('unavailable audit store before apply: no untracked write', () => {
  const w = makeWorld({ applyEnabled: false });
  const v = submit(w); approve(w, v);
  w.cfg.workbooks[WB].applyEnabled = true;
  w.failures.audit = true;
  assert.equal(code(() => w.engine.retryApply(w.ctx(w.reviewer), v.proposalId)), ERR.AUDIT_UNAVAILABLE);
  assert.equal(w.writes.length, 0);
  assert.deepEqual(cell(w, 'B2'), S('Old title'));
});

// ---------- concurrency ----------
test('exclusive-writer guarantee not established: BLOCKED, no write, retryable once fixed', () => {
  const w = makeWorld();
  w.exclusive = { ok: false, reason: 'sheet not protected' };
  const v = submit(w);
  assert.equal(code(() => approve(w, v)), ERR.EXCLUSIVITY_NOT_ESTABLISHED);
  assert.equal(w.writes.length, 0);
  assert.equal(w.proposals.get(v.proposalId).status, STATUS.APPROVED);
  w.exclusive = { ok: true };
  assert.equal(w.engine.retryApply(w.ctx(w.reviewer), v.proposalId).status, STATUS.APPLIED);
});

test('lock unavailable: fail closed with nothing changed', () => {
  const w = makeWorld();
  const v = submit(w);
  w.failures.lockTimeout = true;
  assert.equal(code(() => approve(w, v)), ERR.LOCK_TIMEOUT);
  assert.equal(code(() => submit(w, { clientRequestId: 'req-lockfail1' })), ERR.LOCK_TIMEOUT);
  assert.equal(w.writes.length, 0);
});

test('concurrent modification before write: no unapproved overwrite', () => {
  // A competing edit lands after approval but before apply; the apply-time check must catch it.
  const w = makeWorld({ applyEnabled: false });
  const v = submit(w); approve(w, v);
  w.cfg.workbooks[WB].applyEnabled = true;
  w.setCell('B2', S('Concurrent human edit'));
  assert.equal(code(() => w.engine.retryApply(w.ctx(w.reviewer), v.proposalId)), ERR.TARGET_CONFLICT);
  assert.deepEqual(cell(w, 'B2'), S('Concurrent human edit'));
});

test('KNOWN LIMIT (documented, mock): an edit landing inside the read->write window is NOT detected by the engine', () => {
  // The engine cannot do a true compare-and-swap on Sheets. This test pins the limitation:
  // safety in that window depends entirely on exclusive-writer protection being in force.
  const w = makeWorld();
  const v = submit(w);
  w.hooks.beforeWrite = () => w.setCell('B2', S('edit inside window'));
  const r = approve(w, v);
  assert.equal(r.status, STATUS.APPLIED); // overwritten silently => why exclusivity verification is mandatory
  assert.deepEqual(cell(w, 'B2'), S('New title'));
});

test('read-back mismatch after write is FAILED, never APPLIED', () => {
  const w = makeWorld();
  const v = submit(w);
  w.hooks.beforeWrite = () => { const orig = w.ports.sheet.read; let n = 0; w.ports.sheet.read = (...a) => { const r = orig(...a); return ++n >= 1 ? [[S('someone else')]] : r; }; };
  assert.equal(code(() => approve(w, v)), ERR.READBACK_MISMATCH);
  assert.equal(w.proposals.get(v.proposalId).status, STATUS.FAILED);
});

// ---------- retry / partial failure ----------
test('write interrupted after intent: retry reconciles and does not duplicate', () => {
  const w = makeWorld();
  const body = { changes: [{ range: 'B2:C2', expected: [[S('Old title'), N(10)]], proposed: [[S('A'), N(11)]] }] };
  const v = submit(w, body);
  w.failures.writeAfterFirstCell = true;
  assert.equal(code(() => approve(w, v)), ERR.WRITE_FAILED);
  assert.equal(w.proposals.get(v.proposalId).status, STATUS.APPLYING);
  assert.deepEqual(cell(w, 'B2'), S('A')); assert.deepEqual(cell(w, 'C2'), N(10)); // partial state
  w.failures.writeAfterFirstCell = false;
  const r = w.engine.retryApply(w.ctx(w.reviewer), v.proposalId);
  assert.equal(r.status, STATUS.APPLIED);
  assert.deepEqual(cell(w, 'C2'), N(11));
  assert.equal(w.auditLog.filter((e) => e.event === 'apply_intent').length, 1); // one intent, not two
});

test('crash after write, before completion record: retry completes without rewriting', () => {
  const w = makeWorld();
  const v = submit(w);
  w.failures.auditAfterIntent = true;
  assert.equal(code(() => approve(w, v)), ERR.AUDIT_UNAVAILABLE);
  assert.equal(w.proposals.get(v.proposalId).status, STATUS.APPLYING);
  assert.deepEqual(cell(w, 'B2'), S('New title'));
  const writesBefore = w.writes.length;
  w.failures.auditAfterIntent = false;
  assert.equal(w.engine.retryApply(w.ctx(w.reviewer), v.proposalId).status, STATUS.APPLIED);
  assert.equal(w.writes.length, writesBefore);
  assert.equal(w.auditLog.filter((e) => e.event === 'apply_completed').length, 1);
});

test('retry of an already APPLIED proposal is a no-op', () => {
  const w = makeWorld();
  const v = submit(w); approve(w, v);
  assert.equal(code(() => w.engine.retryApply(w.ctx(w.reviewer), v.proposalId)), ERR.INVALID_STATE);
  assert.equal(w.writes.length, 1);
});

test('unreconcilable state after intent: FAILED with RECONCILIATION_REQUIRED, no further writes', () => {
  const w = makeWorld();
  const v = submit(w);
  w.failures.auditAfterIntent = true;
  code(() => approve(w, v));
  w.failures.auditAfterIntent = false;
  w.setCell('B2', S('Third value')); // neither baseline nor proposed
  const writes = w.writes.length;
  assert.equal(code(() => w.engine.retryApply(w.ctx(w.reviewer), v.proposalId)), ERR.RECONCILIATION_REQUIRED);
  assert.equal(w.proposals.get(v.proposalId).status, STATUS.FAILED);
  assert.equal(w.writes.length, writes);
});

// ---------- misc ----------
test('target store failure leaves no applied state and no write', () => {
  const w = makeWorld();
  const v = submit(w);
  w.failures.storePut = true;
  const c = code(() => approve(w, v));
  assert.notEqual(c, 'NO_ERROR');
  assert.equal(w.writes.length, 0);
});

test('Manila time presentation', () => {
  const { formatManila } = require('../src/engine.js');
  assert.equal(formatManila(Date.parse('2026-12-05T10:00:00Z')), '2026-12-05T18:00:00+08:00');
});
