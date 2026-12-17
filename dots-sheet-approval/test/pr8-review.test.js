'use strict';
// Regression tests for the /code-review findings posted on PR #8 (favorchurch/favor-skills).
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeWorld, proposalBody, WB, DOT_TOKEN, S, N } = require('./helpers/fakes.js');
const { ERR, STATUS } = require('../src/engine.js');

const code = (fn) => { try { fn(); } catch (e) { return e.code || 'NON_APPROVAL_ERROR:' + e.message; } return 'NO_ERROR'; };
const submit = (w, over) => w.engine.submit(w.auth, proposalBody(w, over));
const approve = (w, v, email) => w.engine.decide(w.ctx(email || w.reviewer), v.proposalId, 'APPROVE', v.payloadSeal);
const one = (p) => [{ range: 'B2', expected: [[S('Old title')]], proposed: [[p]] }];
let n = 0; const cid = () => 'req-pr8-' + String(++n).padStart(4, '0');

test('PR8-1: formula allowlist refuses INDIRECT/CHAR tricks, named ranges and sheet refs', () => {
  const w = makeWorld({ allowFormulas: true });
  const f = (v) => code(() => submit(w, { clientRequestId: cid(), changes: one({ t: 'formula', v }) }));
  for (const bad of ['=INDIRECT("Approvals"&CHAR(33)&"B2")', '=CHAR(33)', '=MyRange', '=SUM(MyRange)', '=Approvals!B2',
    "='Audit'!B2", '=IMPORTRANGE("x","y")', '=HYPERLINK("http://x")', '=SUM(C2:C5)+OFFSET(C2,1,1)', '=C2#', '=LAMBDA(x,x)(1)', '=Sheet1.B2']) {
    assert.equal(f(bad), ERR.FORMULA_NOT_ALLOWED, bad);
  }
  for (const good of ['=SUM(C2:C5)', '=IF(C2>1,"yes","no")', '=ROUND(C2*1.5, 2)', '=$C$2+C3', '="a"&"b"', '=AND(TRUE,C2<>0)', '=AVERAGE(C2:D4)/2']) {
    assert.equal(f(good), 'NO_ERROR', good);
  }
});

test('PR8-2: deleting the newest audit row after commit is detected, and its seq is not reused', () => {
  const w = makeWorld();
  submit(w); submit(w, { clientRequestId: cid() });
  assert.equal(w.engine.verifyAuditChain(), 2);
  w.auditLog.pop(); // delete newest committed row
  assert.equal(code(() => w.engine.verifyAuditChain()), ERR.AUDIT_INTEGRITY_FAILED);
  const before = w.auditLog.length;
  assert.equal(code(() => submit(w, { clientRequestId: cid() })), ERR.AUDIT_INTEGRITY_FAILED);
  assert.equal(w.auditLog.length, before); // nothing appended on top of a tampered head
});

test('PR8-2b: a failed append (anchor pending) is still tolerated and recovers', () => {
  const w = makeWorld();
  submit(w);
  const orig = w.ports.audit.append;
  w.ports.audit.append = () => { throw new Error('audit down'); };
  assert.equal(code(() => submit(w, { clientRequestId: cid() })), ERR.AUDIT_UNAVAILABLE);
  assert.equal(w.anchorState.committed, false);
  w.ports.audit.append = orig;
  assert.equal(w.engine.verifyAuditChain(), 1);
  submit(w, { clientRequestId: cid() });
  assert.equal(w.engine.verifyAuditChain(), 2);
  assert.equal(w.anchorState.committed, true);
});

test('PR8-3: month-name dates and accounting negatives are refused as strings; ordinary words are not', () => {
  const w = makeWorld();
  for (const bad of ['Jan 5', '5 March 2026', 'Sept. 3', '(123)', '($1,200.50)', 'December 25, 2026']) {
    assert.equal(code(() => submit(w, { clientRequestId: cid(), changes: one(S(bad)) })), ERR.INVALID_PROPOSAL, bad);
  }
  for (const good of ['Marketing plan 2', 'Mayor visit', 'Octagon room', 'Group (A)', 'Decision log']) {
    assert.equal(code(() => submit(w, { clientRequestId: cid(), changes: one(S(good)) })), 'NO_ERROR', good);
  }
});

test('PR8-4: Sheets rewriting formula text does not turn a correct write into FAILED (mock normalization)', () => {
  const w = makeWorld({ allowFormulas: true });
  w.normalizeFormulas = true;
  const v = submit(w, { changes: [{ range: 'D2', expected: [[{ t: 'empty' }]], proposed: [[{ t: 'formula', v: '=sum(c2:c5)' }]] }] });
  const r = approve(w, v);
  assert.equal(r.status, STATUS.APPLIED);
  assert.deepEqual(w.grid.get('D2'), { t: 'formula', v: '=SUM(C2:C5)' });
});

test('PR8-4b: normalization never equates different string literals inside formulas', () => {
  const w = makeWorld({ allowFormulas: true });
  w.setCell('D2', { t: 'formula', v: '=IF(C2>1,"YES","no")' });
  const v = submit(w, { changes: [{ range: 'D2', expected: [[{ t: 'formula', v: '=IF(C2>1,"yes","no")' }]], proposed: [[{ t: 'formula', v: '=IF(C2>1,"ok","no")' }]] }] });
  assert.equal(code(() => approve(w, v)), ERR.TARGET_CONFLICT); // "YES" != "yes" inside quotes
});

test('PR8-5: generic error no longer claims nothing changed', () => {
  const w = makeWorld();
  w.ports.registry.listSubmitters = () => { throw new Error('boom'); };
  const r = w.entry.submitProposal({ credential: DOT_TOKEN, proposal: proposalBody(w) });
  assert.equal(r.error.code, ERR.INTERNAL_ERROR);
  assert.ok(!/nothing was changed/.test(r.error.message));
  assert.match(r.error.message, /check the proposal status/i);
});

test('PR8-6: audit failure at decision rolls the decision back (no phantom approval)', () => {
  const w = makeWorld({ applyEnabled: false });
  const v = submit(w);
  const orig = w.ports.audit.append;
  w.ports.audit.append = (e) => { if (e.event === 'proposal_approved') throw new Error('audit down'); return orig(e); };
  assert.equal(code(() => approve(w, v)), ERR.AUDIT_UNAVAILABLE);
  assert.equal(w.proposals.get(v.proposalId).status, STATUS.PENDING);
  assert.equal(w.approvals.size, 0);
  assert.ok(!w.auditLog.some((e) => e.event === 'proposal_approved'));
  w.ports.audit.append = orig;
  assert.equal(approve(w, v).status, STATUS.APPROVED); // can be decided again normally
});

test('PR8-6d: decision save failure leaves NO approval in the audit log (the finding as reported)', () => {
  const w = makeWorld({ applyEnabled: false });
  const v = submit(w);
  const put = w.ports.store.putProposal;
  w.ports.store.putProposal = (rec) => { if (rec.status === STATUS.APPROVED) throw new Error('store down'); return put(rec); };
  assert.notEqual(code(() => approve(w, v)), 'NO_ERROR');
  assert.ok(!w.auditLog.some((e) => e.event === 'proposal_approved'), 'audit must not record a decision that did not take effect');
  assert.equal(w.approvals.size, 0);
  assert.equal(w.proposals.get(v.proposalId).status, STATUS.PENDING);
});

test('PR8-6b (defence in depth, not a regression test): if rollback also fails, an unaudited approval can never be applied', () => {
  const w = makeWorld({ applyEnabled: false });
  const v = submit(w);
  const orig = w.ports.audit.append;
  w.ports.audit.append = (e) => { if (e.event === 'proposal_approved') throw new Error('audit down'); return orig(e); };
  w.failures.deleteApproval = true;
  assert.equal(code(() => approve(w, v)), ERR.AUDIT_UNAVAILABLE);
  w.ports.audit.append = orig; w.failures.deleteApproval = false;
  // force the inconsistent state an attacker or crash could leave behind
  w.proposals.get(v.proposalId).status = STATUS.APPROVED;
  w.cfg.workbooks[WB].applyEnabled = true;
  assert.equal(code(() => w.engine.retryApply(w.ctx(w.reviewer), v.proposalId)), ERR.APPROVAL_INVALID);
  assert.equal(w.writes.length, 0);
  assert.deepEqual(w.grid.get('B2'), S('Old title'));
});

test('PR8-6c: rejection audit failure also rolls back', () => {
  const w = makeWorld();
  const v = submit(w);
  const orig = w.ports.audit.append;
  w.ports.audit.append = (e) => { if (e.event === 'proposal_rejected') throw new Error('audit down'); return orig(e); };
  assert.equal(code(() => w.engine.decide(w.ctx(w.reviewer), v.proposalId, 'REJECT', v.payloadSeal)), ERR.AUDIT_UNAVAILABLE);
  assert.equal(w.proposals.get(v.proposalId).status, STATUS.PENDING);
});

test('PR8-nit8: operator emails match case-insensitively (auth and self-approval)', () => {
  const w = makeWorld();
  w.registry.submitters[0].operatorEmails = ['Operator@Favor.Example'];
  const v = w.engine.submit({ method: 'verified_operator', verifiedEmail: 'operator@favor.example' }, proposalBody(w));
  assert.equal(v.status, STATUS.PENDING);
  assert.equal(code(() => approve(w, v, 'operator@favor.example')), ERR.SELF_APPROVAL_DENIED);
});

test('PR8-nit9: reviewer entry without workbooks does not crash the list', () => {
  const w = makeWorld();
  submit(w);
  w.registry.reviewers['nowb@favor.example'] = { status: 'active' };
  assert.deepEqual(w.engine.listForReview(w.ctx('nowb@favor.example')), []);
});

test('PR8-nit10: exact replay after the deadline returns the original; changed replay still conflicts', () => {
  const w = makeWorld();
  const v = submit(w);
  w.now = Date.parse('2026-12-10T00:00:00+08:00'); // past usefulThrough
  const again = submit(w);
  assert.equal(again.proposalId, v.proposalId); assert.equal(again.duplicate, true); assert.equal(again.status, STATUS.EXPIRED);
  assert.equal(code(() => submit(w, { reason: 'different' })), ERR.IDEMPOTENCY_CONFLICT);
});
