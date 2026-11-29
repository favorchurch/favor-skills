'use strict';
// MOCK ports for offline tests. Nothing here talks to Google. Results from
// these tests are mock evidence only (see docs/handoff.md "Testing evidence").
const nodeCrypto = require('node:crypto');
const { createEngine } = require('../../src/engine.js');
const { createEntrypoints } = require('../../src/entrypoints.js');

const KEY = 'test-only-hmac-key-not-a-secret';
const WB = 'wb_synthetic_1';
const SHEET = '1001';
const T0 = Date.parse('2026-12-01T00:00:00+08:00');
const DOT_TOKEN = 'dot-test-credential-0123456789-abcdef';
const hm = (m, k = KEY) => nodeCrypto.createHmac('sha256', k).update(m).digest('hex');

const S = (v) => ({ t: 'string', v });
const N = (v) => ({ t: 'number', v });
const EMPTY = { t: 'empty' };

function makeWorld(opts = {}) {
  const w = { now: T0, uuid: 0, failures: {}, hooks: {}, exclusive: { ok: true }, writes: [], lockHeld: false };
  const cfg = {
    lockTimeoutMs: 1000,
    maxUsefulThroughDays: 30,
    workbooks: {
      [WB]: {
        sheets: { [SHEET]: { allowedRanges: ['B2:D10'] } },
        allowFormulas: opts.allowFormulas === true,
        applyEnabled: opts.applyEnabled !== false,
        requireExclusiveWriter: opts.requireExclusiveWriter !== false,
        maxCells: 10
      }
    }
  };
  const grid = new Map(); // "B2" -> typed cell
  const key = (c, r) => String.fromCharCode(64 + c) + r;
  w.grid = grid;
  w.setCell = (a1, cell) => grid.set(a1, cell);
  const cellAt = (c, r) => grid.get(key(c, r)) || EMPTY;
  const parse = (a1) => require('../../src/engine.js').parseA1(a1);

  const proposals = new Map(), approvals = new Map(), auditLog = [];
  w.proposals = proposals; w.approvals = approvals; w.auditLog = auditLog;

  w.registry = {
    submitters: [{ id: 'dots-shared', status: 'active', credentialSeal: hm('cred:' + DOT_TOKEN), workbooks: [WB],
      authMethods: ['bearer', 'verified_operator'], operatorEmails: ['operator@favor.example'] }],
    reviewers: { 'reviewer@favor.example': { status: 'active', workbooks: [WB] },
      'operator@favor.example': { status: 'active', workbooks: [WB] },
      'admin@favor.example': undefined },
    admins: ['admin@favor.example']
  };

  const ports = {
    clock: { now: () => w.now },
    crypto: { hmac: (m) => hm(m) },
    newId: () => 'id' + (++w.uuid),
    lock: {
      run(timeout, fn) {
        if (w.failures.lockTimeout) { const e = new Error('timeout'); e.name = 'LockTimeout'; throw e; }
        if (w.lockHeld) throw new Error('reentrant lock misuse');
        w.lockHeld = true;
        try { return fn(); } finally { w.lockHeld = false; }
      }
    },
    store: {
      getProposal: (id) => (proposals.has(id) ? JSON.parse(JSON.stringify(proposals.get(id))) : null),
      putProposal: (rec) => { if (w.failures.storePut) throw new Error('store down'); proposals.set(rec.proposalId, JSON.parse(JSON.stringify(rec))); },
      listProposals: () => [...proposals.values()].map((r) => JSON.parse(JSON.stringify(r))),
      findByIdempotency: (sid, cid) => {
        for (const r of proposals.values()) if (r.payload.submitter === sid && r.payload.clientRequestId === cid) return JSON.parse(JSON.stringify(r));
        return null;
      },
      getApproval: (id) => (approvals.has(id) ? JSON.parse(JSON.stringify(approvals.get(id))) : null),
      putApproval: (a) => approvals.set(a.proposalId, JSON.parse(JSON.stringify(a))),
      deleteApproval: (id) => { if (w.failures.deleteApproval) throw new Error('store down'); approvals.delete(id); }
    },
    audit: {
      last: () => { if (w.failures.audit) throw new Error('audit down'); return auditLog.length ? auditLog[auditLog.length - 1] : null; },
      append: (e) => {
        if (w.failures.audit) throw new Error('audit down');
        if (w.failures.auditAfterIntent && auditLog.some((x) => x.event === 'apply_intent') && e.event === 'apply_completed') throw new Error('audit down');
        auditLog.push(JSON.parse(JSON.stringify(e)));
      },
      all: () => { if (w.failures.audit) throw new Error('audit down'); return auditLog.map((e) => JSON.parse(JSON.stringify(e))); }
    },
    sheet: {
      read(wb, sh, a1) {
        if (wb !== WB || sh !== SHEET) throw new Error('wrong workbook/sheet');
        const r = parse(a1), out = [];
        for (let row = r.r1; row <= r.r2; row++) { const line = []; for (let c = r.c1; c <= r.c2; c++) line.push(cellAt(c, row)); out.push(line); }
        return out;
      },
      write(wb, sh, a1, cells) {
        if (wb !== WB || sh !== SHEET) throw new Error('wrong workbook/sheet');
        if (w.hooks.beforeWrite) w.hooks.beforeWrite(a1);
        const r = parse(a1);
        for (let i = 0; i < cells.length; i++) for (let j = 0; j < cells[i].length; j++) {
          if (w.failures.writeAfterFirstCell && (i + j) > 0) throw new Error('write interrupted');
          let c = cells[i][j];
          // MOCK of Sheets rewriting formula text (=sum(c2:c5) -> =SUM(C2:C5)) when enabled.
          if (w.normalizeFormulas && c.t === 'formula') c = { t: 'formula', v: c.v.replace(/[a-z]+(?=\()|[a-z]{1,3}[0-9]+/g, (x) => x.toUpperCase()).replace(/\s+/g, '') };
          grid.set(key(r.c1 + j, r.r1 + i), c);
        }
        w.writes.push(a1);
      },
      verifyExclusiveWriter: () => w.exclusive
    },
    registry: {
      listSubmitters: () => w.registry.submitters.map((s) => ({ ...s })),
      getSubmitter: (id) => { const s = w.registry.submitters.find((x) => x.id === id); return s ? { ...s } : null; },
      getReviewer: (email) => { const r = w.registry.reviewers[email]; return r ? { email, ...r } : null; }
    }
  };
  w.anchorState = null;
  ports.anchor = { get: () => (w.anchorState ? { ...w.anchorState } : null), set: (a) => { if (w.failures.anchor) throw new Error('anchor down'); w.anchorState = { ...a }; } };
  w.ports = ports;
  w.engine = createEngine(ports, cfg);
  w.cfg = cfg;
  w.user = ''; // simulated platform-verified active user ('' = unavailable)
  w.entry = createEntrypoints(w.engine, { activeUserEmail: () => w.user });
  w.auth = { method: 'bearer', credential: DOT_TOKEN };
  w.ctx = (email) => ({ source: 'active_user_session', verifiedEmail: email });
  w.reviewer = 'reviewer@favor.example';
  w.setCell('B2', S('Old title')); w.setCell('C2', N(10));
  return w;
}

function proposalBody(w, over = {}) {
  return Object.assign({
    clientRequestId: 'req-00000001',
    workbookId: WB, sheetId: SHEET,
    changes: [{ range: 'B2', expected: [[S('Old title')]], proposed: [[S('New title')]] }],
    reason: 'Synthetic: correct the title', source: 'synthetic-fixture-001',
    usefulThrough: '2026-12-05T18:00:00+08:00'
  }, over);
}

module.exports = { makeWorld, proposalBody, WB, SHEET, T0, DOT_TOKEN, S, N, EMPTY, hm, KEY };
