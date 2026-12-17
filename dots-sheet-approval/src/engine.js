/**
 * Dots Sheet Approval — core engine (v0.1.1)
 *
 * Pure logic with injected ports. No Google APIs are referenced here, so the
 * same file runs under Node (offline tests) and Apps Script (V8). Adapters
 * supply: clock, crypto (HMAC with a server-held key), lock, store, audit,
 * sheet, registry. See references/security.md for the trust model.
 *
 * Fail-closed rule: any identity, integrity, authorization, audit, or
 * concurrency guarantee that cannot be established stops the operation
 * BEFORE any target write.
 */
(function (global) {
  'use strict';

  var STATUS = {
    PENDING: 'PENDING', REJECTED: 'REJECTED', EXPIRED: 'EXPIRED', CONFLICT: 'CONFLICT',
    APPROVED: 'APPROVED', APPLYING: 'APPLYING', APPLIED: 'APPLIED', FAILED: 'FAILED',
    BLOCKED_SECURITY: 'BLOCKED_SECURITY'
  };

  var ERR = {
    UNAUTHENTICATED: 'UNAUTHENTICATED',
    SUBMITTER_REVOKED: 'SUBMITTER_REVOKED',
    SUBMITTER_NOT_AUTHORIZED: 'SUBMITTER_NOT_AUTHORIZED',
    REVIEWER_IDENTITY_MISSING: 'REVIEWER_IDENTITY_MISSING',
    REVIEWER_NOT_AUTHORIZED: 'REVIEWER_NOT_AUTHORIZED',
    REVIEWER_REVOKED: 'REVIEWER_REVOKED',
    SELF_APPROVAL_DENIED: 'SELF_APPROVAL_DENIED',
    INVALID_PROPOSAL: 'INVALID_PROPOSAL',
    TARGET_NOT_ALLOWED: 'TARGET_NOT_ALLOWED',
    FORMULA_NOT_ALLOWED: 'FORMULA_NOT_ALLOWED',
    PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
    USEFUL_THROUGH_INVALID: 'USEFUL_THROUGH_INVALID',
    IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
    NOT_FOUND: 'NOT_FOUND',
    INVALID_STATE: 'INVALID_STATE',
    PROPOSAL_EXPIRED: 'PROPOSAL_EXPIRED',
    STALE_REVIEW: 'STALE_REVIEW',
    TARGET_CONFLICT: 'TARGET_CONFLICT',
    INTEGRITY_FAILED: 'INTEGRITY_FAILED',
    APPROVAL_INVALID: 'APPROVAL_INVALID',
    APPLY_DISABLED: 'APPLY_DISABLED',
    EXCLUSIVITY_NOT_ESTABLISHED: 'EXCLUSIVITY_NOT_ESTABLISHED',
    AUDIT_UNAVAILABLE: 'AUDIT_UNAVAILABLE',
    AUDIT_INTEGRITY_FAILED: 'AUDIT_INTEGRITY_FAILED',
    LOCK_TIMEOUT: 'LOCK_TIMEOUT',
    WRITE_FAILED: 'WRITE_FAILED',
    READBACK_MISMATCH: 'READBACK_MISMATCH',
    RECONCILIATION_REQUIRED: 'RECONCILIATION_REQUIRED',
    FORBIDDEN: 'FORBIDDEN',
    INTERNAL_ERROR: 'INTERNAL_ERROR'
  };

  function ApprovalError(code, message, details) {
    this.name = 'ApprovalError';
    this.code = code;
    this.message = message || code;
    this.details = details || null;
  }
  ApprovalError.prototype = Object.create(Error.prototype);
  ApprovalError.prototype.constructor = ApprovalError;

  function fail(code, message, details) { throw new ApprovalError(code, message, details); }

  // ---------- canonical JSON, constant-time compare, small utils ----------

  function canonicalize(v) {
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return JSON.stringify(v);
    if (typeof v === 'number') {
      if (!isFinite(v)) fail(ERR.INVALID_PROPOSAL, 'non-finite number');
      return JSON.stringify(v);
    }
    if (Array.isArray(v)) return '[' + v.map(canonicalize).join(',') + ']';
    if (typeof v === 'object') {
      return '{' + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined; })
        .map(function (k) { return JSON.stringify(k) + ':' + canonicalize(v[k]); }).join(',') + '}';
    }
    fail(ERR.INVALID_PROPOSAL, 'unsupported value type');
  }

  function constantTimeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    var diff = a.length ^ b.length;
    var n = Math.max(a.length, b.length);
    for (var i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    return diff === 0;
  }

  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  var MANILA_OFFSET_MS = 8 * 3600 * 1000; // Asia/Manila is UTC+8, no DST.
  function formatManila(ms) {
    return new Date(ms + MANILA_OFFSET_MS).toISOString().replace(/\.\d{3}Z$/, '+08:00');
  }

  // ---------- A1 range handling ----------

  function colToNum(s) { var n = 0; for (var i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64); return n; }

  function parseA1(a1) {
    if (typeof a1 !== 'string') return null;
    var m = /^([A-Z]{1,3})([1-9][0-9]{0,5})(?::([A-Z]{1,3})([1-9][0-9]{0,5}))?$/.exec(a1);
    if (!m) return null;
    var c1 = colToNum(m[1]), r1 = parseInt(m[2], 10);
    var c2 = m[3] ? colToNum(m[3]) : c1, r2 = m[4] ? parseInt(m[4], 10) : r1;
    if (c2 < c1 || r2 < r1) return null;
    if (c2 > 18278) return null;
    return { c1: c1, r1: r1, c2: c2, r2: r2, rows: r2 - r1 + 1, cols: c2 - c1 + 1 };
  }
  function contains(outer, inner) {
    return inner.c1 >= outer.c1 && inner.c2 <= outer.c2 && inner.r1 >= outer.r1 && inner.r2 <= outer.r2;
  }
  function overlaps(a, b) {
    return !(a.c2 < b.c1 || b.c2 < a.c1 || a.r2 < b.r1 || b.r2 < a.r1);
  }

  // ---------- typed cell model ----------

  // Formulas are validated against an ALLOWLIST (a deny-list missed INDIRECT/CHAR tricks and named ranges).
  // Permitted: functions below, same-sheet A1 refs, numbers, double-quoted strings, arithmetic/comparison
  // operators. Anything else (other functions, bare names / named ranges, '!' sheet refs, quotes) is refused.
  var FORMULA_FUNCS = ['SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'COUNTA', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'ABS', 'IF', 'AND', 'OR', 'NOT', 'LEN', 'UPPER', 'LOWER', 'TRIM', 'CONCATENATE'];
  function checkFormula(f) {
    if (f.charAt(0) !== '=') return 'must start with =';
    var body = f.slice(1), i = 0, prevFunc = false;
    while (i < body.length) {
      var rest = body.slice(i), m;
      if ((m = /^"(?:[^"]|"")*"/.exec(rest))) { i += m[0].length; prevFunc = false; continue; }   // string literal
      if ((m = /^\s+/.exec(rest))) { i += m[0].length; continue; }
      if ((m = /^\$?[A-Za-z]{1,3}\$?[0-9]{1,7}(?::\$?[A-Za-z]{1,3}\$?[0-9]{1,7})?(?![A-Za-z0-9_.(])/.exec(rest))) { i += m[0].length; prevFunc = false; continue; } // A1 ref
      if ((m = /^[A-Za-z][A-Za-z0-9_.]*(?=\s*\()/.exec(rest))) {                                   // function name
        if (FORMULA_FUNCS.indexOf(m[0].toUpperCase()) === -1) return 'function ' + m[0].toUpperCase() + ' is not allowed';
        i += m[0].length; prevFunc = true; continue;
      }
      if ((m = /^(?:[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|\.[0-9]+)/.exec(rest))) { i += m[0].length; continue; } // number
      if ((m = /^(?:<=|>=|<>|[-+*\/^&=<>(),;%])/.exec(rest))) { i += m[0].length; continue; }      // operators
      if (/^(TRUE|FALSE)(?![A-Za-z0-9_])/i.test(rest)) { i += /^(TRUE|FALSE)/i.exec(rest)[0].length; continue; }
      return 'unsupported token near "' + rest.slice(0, 12) + '" (names, named ranges and sheet references are not allowed)';
    }
    return null;
  }
  // Sheets normalizes formula text (function/ref case, spacing). Compare outside string literals case- and space-insensitively.
  function normFormula(f) {
    return f.replace(/("(?:[^"]|"")*")|([^"]+)/g, function (_, str, other) { return str ? str : other.replace(/\s+/g, '').toUpperCase(); });
  }

  // Invisible / direction-changing / control characters make what a reviewer sees differ from what is sealed.
  var BAD_CHARS = /[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB]/;
  function assertPlainText(str, where) {
    if (BAD_CHARS.test(str)) fail(ERR.INVALID_PROPOSAL, 'control, invisible or bidi characters are not allowed', where);
    if (str !== str.trim()) fail(ERR.INVALID_PROPOSAL, 'leading/trailing whitespace is not allowed', where);
    if (str.charAt(0) === "'") fail(ERR.INVALID_PROPOSAL, 'a leading apostrophe is swallowed by Sheets', where);
  }
  // Conservative: anything made only of digits and number/date/time/currency punctuation, or a boolean word.
  var MONTHS = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\b/i;
  function looksCoercible(str) {
    if (/^(true|false)$/i.test(str)) return true;
    if (/^\(\s*[0-9.,\s$\u20AC\u00A3\u20B1\u00A5%]+\)$/.test(str)) return true;                // (123) accounting negative
    if (/\d/.test(str) && /^[0-9\s.,\/:$\u20AC\u00A3\u20B1\u00A5%+\-eEAaPpMm]+$/.test(str)) return true; // numbers/dates/times/currency
    if (/\d/.test(str) && MONTHS.test(str) && str.replace(MONTHS, '').replace(/[0-9\s.,\/:\-]/g, '') === '') return true; // "Jan 5", "5 March 2026"
    return false;
  }

  function validateCell(cell, policy, where) {
    if (!cell || typeof cell !== 'object' || Array.isArray(cell)) fail(ERR.INVALID_PROPOSAL, 'cell must be an object', where);
    var keys = Object.keys(cell);
    switch (cell.t) {
      case 'empty':
        if (keys.length !== 1) fail(ERR.INVALID_PROPOSAL, 'empty cell takes no value', where);
        return;
      case 'string':
        if (typeof cell.v !== 'string' || keys.length !== 2) fail(ERR.INVALID_PROPOSAL, 'bad string cell', where);
        if (!cell.v.length) fail(ERR.INVALID_PROPOSAL, 'use {"t":"empty"} for an empty cell', where);
        if (cell.v.length > policy.maxStringLength) fail(ERR.PAYLOAD_TOO_LARGE, 'string too long', where);
        // A string that Sheets would parse as a formula/command is rejected outright.
        if (/^[=+\-@]/.test(cell.v)) fail(ERR.FORMULA_NOT_ALLOWED, 'string values may not start with = + - or @', where);
        assertPlainText(cell.v, where);
        if (looksCoercible(cell.v)) fail(ERR.INVALID_PROPOSAL, 'Sheets would convert this string to a number/date/boolean; use a typed cell', where);
        return;
      case 'number':
        if (typeof cell.v !== 'number' || !isFinite(cell.v) || keys.length !== 2) fail(ERR.INVALID_PROPOSAL, 'bad number cell', where);
        return;
      case 'boolean':
        if (typeof cell.v !== 'boolean' || keys.length !== 2) fail(ERR.INVALID_PROPOSAL, 'bad boolean cell', where);
        return;
      case 'formula':
        if (typeof cell.v !== 'string' || keys.length !== 2 || cell.v.charAt(0) !== '=') fail(ERR.INVALID_PROPOSAL, 'bad formula cell', where);
        if (!policy.allowFormulas) fail(ERR.FORMULA_NOT_ALLOWED, 'formulas are not enabled for this workbook', where);
        if (cell.v.length > policy.maxFormulaLength) fail(ERR.PAYLOAD_TOO_LARGE, 'formula too long', where);
        if (BAD_CHARS.test(cell.v)) fail(ERR.FORMULA_NOT_ALLOWED, 'formula contains hidden characters', where);
        var why = checkFormula(cell.v);
        if (why) fail(ERR.FORMULA_NOT_ALLOWED, 'formula refused: ' + why, where);
        return;
      default:
        fail(ERR.INVALID_PROPOSAL, 'unknown cell type', where);
    }
  }

  function normCell(c) { return c && c.t === 'formula' && typeof c.v === 'string' ? { t: 'formula', v: normFormula(c.v) } : c; }
  function cellsEqual(a, b) { return canonicalize(normCell(a)) === canonicalize(normCell(b)); }
  function gridsEqual(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every(function (row, i) { return Array.isArray(row) && Array.isArray(b[i]) && row.length === b[i].length && row.every(function (c, j) { return cellsEqual(c, b[i][j]); }); });
  }

  // ---------- engine factory ----------

  var ALLOWED_PROPOSAL_KEYS = ['clientRequestId', 'workbookId', 'sheetId', 'changes', 'reason', 'source', 'usefulThrough'];

  function createEngine(ports, config) {
    var clock = ports.clock, crypto = ports.crypto, lock = ports.lock, store = ports.store,
      audit = ports.audit, sheet = ports.sheet, registry = ports.registry;
    var lockTimeoutMs = (config && config.lockTimeoutMs) || 10000;
    var maxUsefulThroughDays = (config && config.maxUsefulThroughDays) || 30;

    // ----- helpers -----

    function workbookPolicy(workbookId) {
      var w = config.workbooks && Object.prototype.hasOwnProperty.call(config.workbooks, workbookId) ? config.workbooks[workbookId] : null;
      if (!w) fail(ERR.TARGET_NOT_ALLOWED, 'workbook is not allowlisted');
      return {
        sheets: w.sheets || {},
        allowFormulas: w.allowFormulas === true,
        maxCells: w.maxCells || 50,
        maxStringLength: w.maxStringLength || 1000,
        maxFormulaLength: w.maxFormulaLength || 500,
        applyEnabled: w.applyEnabled === true,
        requireExclusiveWriter: w.requireExclusiveWriter !== false // default TRUE
      };
    }

    function withLock(fn) {
      try {
        return lock.run(lockTimeoutMs, fn);
      } catch (e) {
        if (e instanceof ApprovalError) throw e;
        if (e && e.name === 'LockTimeout') fail(ERR.LOCK_TIMEOUT, 'could not obtain the exclusive lock; nothing was changed');
        throw e;
      }
    }

    function sealPayload(payload) { return crypto.hmac('payload:' + canonicalize(payload)); }
    function sealApproval(a) {
      return crypto.hmac('approval:' + canonicalize({
        proposalId: a.proposalId, payloadSeal: a.payloadSeal, decision: a.decision,
        reviewer: a.reviewer, decidedAtMs: a.decidedAtMs
      }));
    }

    var anchor = ports.anchor || null; // optional external head anchor (Script Properties in the adapter)

    function appendAudit(event, proposalId, actor, data) {
      var last;
      try {
        last = audit.last();
        var entry = {
          seq: last ? last.seq + 1 : 1, tsMs: clock.now(), event: event, proposalId: proposalId || null,
          actor: actor, data: data || {}, prevSeal: last ? last.seal : 'GENESIS'
        };
        entry.seal = crypto.hmac('audit:' + entry.prevSeal + ':' + canonicalize({
          seq: entry.seq, tsMs: entry.tsMs, event: entry.event, proposalId: entry.proposalId, actor: entry.actor, data: entry.data
        }));
        if (anchor) {
          // Refuse to append on top of a head that disagrees with a COMMITTED anchor (row deleted/rewritten).
          var a0 = anchor.get();
          if (a0 && a0.committed && (!last || a0.seq !== last.seq || !constantTimeEqual(a0.seal, last.seal))) {
            fail(ERR.AUDIT_INTEGRITY_FAILED, 'audit log head does not match the committed anchor (truncation?)');
          }
          anchor.set({ seq: entry.seq, seal: entry.seal, prevSeal: entry.prevSeal, committed: false }); // phase 1: pending
        }
        audit.append(entry);
        if (anchor) {
          try { anchor.set({ seq: entry.seq, seal: entry.seal, prevSeal: entry.prevSeal, committed: true }); } // phase 2: committed
          catch (ignore) { /* pending anchor that matches the head is still accepted by verifyAuditChain */ }
        }
        return entry;
      } catch (e) {
        if (e instanceof ApprovalError) throw e;
        fail(ERR.AUDIT_UNAVAILABLE, 'audit record could not be persisted');
      }
    }

    function verifyAuditChain() {
      var entries = audit.all();
      var prev = 'GENESIS';
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i];
        var expected = crypto.hmac('audit:' + prev + ':' + canonicalize({
          seq: e.seq, tsMs: e.tsMs, event: e.event, proposalId: e.proposalId, actor: e.actor, data: e.data
        }));
        if (e.seq !== i + 1 || e.prevSeal !== prev || !constantTimeEqual(expected, e.seal)) {
          fail(ERR.AUDIT_INTEGRITY_FAILED, 'audit chain verification failed at seq ' + (i + 1));
        }
        prev = e.seal;
      }
      if (anchor) {
        var a = anchor.get(), last = entries.length ? entries[entries.length - 1] : null;
        var inSync = !!(a && last && a.seq === last.seq && constantTimeEqual(a.seal, last.seal));
        // Only an UNCOMMITTED anchor may be one ahead (append failed after phase 1). A committed anchor ahead = deleted row.
        var pendingAhead = !!(a && a.committed !== true && (last ? a.seq === last.seq + 1 && a.prevSeal === last.seal : a.seq === 1 && a.prevSeal === 'GENESIS'));
        var okAnchor = !a ? entries.length === 0 : (inSync || pendingAhead);
        if (!okAnchor) fail(ERR.AUDIT_INTEGRITY_FAILED, 'audit log head does not match the external anchor (truncation?)');
      }
      return entries.length;
    }

    function getProposalOrNull(id) {
      if (typeof id !== 'string') return null;
      return store.getProposal(id);
    }

    function verifyProposalSeal(rec) {
      if (!constantTimeEqual(sealPayload(rec.payload), rec.payloadSeal)) {
        fail(ERR.INTEGRITY_FAILED, 'proposal payload does not match its seal');
      }
    }

    function saveProposal(rec) {
      rec.updatedAtMs = clock.now();
      store.putProposal(rec);
    }

    // ----- identity -----

    function authenticateSubmitter(auth) {
      if (!auth || typeof auth !== 'object') fail(ERR.UNAUTHENTICATED, 'missing credentials');
      var list = registry.listSubmitters();
      var match = null;
      if (auth.method === 'bearer') {
        if (typeof auth.credential !== 'string' || auth.credential.length < 20) fail(ERR.UNAUTHENTICATED, 'invalid credential');
        var seal = crypto.hmac('cred:' + auth.credential);
        for (var i = 0; i < list.length; i++) {
          if (list[i].credentialSeal && constantTimeEqual(seal, list[i].credentialSeal)) match = list[i];
        }
      } else if (auth.method === 'verified_operator') {
        // Identity comes from the platform session (adapter-provided), never from the request body.
        if (!auth.verifiedEmail || typeof auth.verifiedEmail !== 'string') fail(ERR.UNAUTHENTICATED, 'operator identity unavailable');
        var email = auth.verifiedEmail.toLowerCase();
        for (var j = 0; j < list.length; j++) {
          if (list[j].operatorEmails && list[j].operatorEmails.map(function (x) { return String(x).toLowerCase(); }).indexOf(email) !== -1 &&
            list[j].authMethods && list[j].authMethods.indexOf('verified_operator') !== -1) match = list[j];
        }
      }
      if (!match) fail(ERR.UNAUTHENTICATED, 'credentials not recognized');
      if (match.status !== 'active') fail(ERR.SUBMITTER_REVOKED, 'submitter identity is revoked');
      return match;
    }

    function requireReviewerCtx(ctx) {
      if (!ctx || typeof ctx !== 'object' || ctx.source !== 'active_user_session' ||
        typeof ctx.verifiedEmail !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ctx.verifiedEmail)) {
        fail(ERR.REVIEWER_IDENTITY_MISSING, 'a verified human reviewer identity is required');
      }
      return ctx.verifiedEmail.toLowerCase();
    }

    function authorizeReviewer(email, workbookId, submitter, relayedBy) {
      var r = registry.getReviewer(email);
      if (!r) fail(ERR.REVIEWER_NOT_AUTHORIZED, 'not a registered reviewer');
      if (r.status !== 'active') fail(ERR.REVIEWER_REVOKED, 'reviewer access is revoked');
      if (!r.workbooks || r.workbooks.indexOf(workbookId) === -1) fail(ERR.REVIEWER_NOT_AUTHORIZED, 'reviewer not authorized for this workbook');
      if (submitter) {
        var ops = (submitter.operatorEmails || []).map(function (x) { return x.toLowerCase(); });
        if (email === String(submitter.id).toLowerCase() || ops.indexOf(email) !== -1 || (relayedBy && email === relayedBy)) {
          fail(ERR.SELF_APPROVAL_DENIED, 'a submitter (or its operator) cannot decide its own proposal');
        }
      }
      return r;
    }

    // ----- validation -----

    function validateProposalBody(body, principal) {
      if (!body || typeof body !== 'object' || Array.isArray(body)) fail(ERR.INVALID_PROPOSAL, 'proposal must be an object');
      var unknown = Object.keys(body).filter(function (k) { return ALLOWED_PROPOSAL_KEYS.indexOf(k) === -1; });
      if (unknown.length) fail(ERR.INVALID_PROPOSAL, 'unknown or server-controlled fields are not accepted', { fields: unknown });
      if (canonicalize(body).length > 20000) fail(ERR.PAYLOAD_TOO_LARGE, 'proposal exceeds 20000 characters');

      ['clientRequestId', 'workbookId', 'sheetId', 'reason', 'source', 'usefulThrough'].forEach(function (k) {
        if (typeof body[k] !== 'string' || !body[k].length) fail(ERR.INVALID_PROPOSAL, 'missing or non-string field: ' + k);
      });
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(body.clientRequestId)) fail(ERR.INVALID_PROPOSAL, 'clientRequestId must be 8-64 chars [A-Za-z0-9_-]');
      if (body.reason.length > 500) fail(ERR.PAYLOAD_TOO_LARGE, 'reason exceeds 500 characters');
      if (body.source.length > 500) fail(ERR.PAYLOAD_TOO_LARGE, 'source exceeds 500 characters');
      assertPlainText(body.reason, { field: 'reason' });
      assertPlainText(body.source, { field: 'source' });

      var wp = workbookPolicy(body.workbookId);
      if (!principal.workbooks || principal.workbooks.indexOf(body.workbookId) === -1) {
        fail(ERR.SUBMITTER_NOT_AUTHORIZED, 'submitter not authorized for this workbook');
      }
      if (!/^[0-9]{1,12}$/.test(body.sheetId) || !Object.prototype.hasOwnProperty.call(wp.sheets, body.sheetId)) {
        fail(ERR.TARGET_NOT_ALLOWED, 'sheet is not allowlisted');
      }
      var allowed = (wp.sheets[body.sheetId].allowedRanges || []).map(parseA1).filter(Boolean);

      // useful-through: explicit Asia/Manila offset, future, bounded
      var ut = body.usefulThrough;
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?\+08:00$/.test(ut)) {
        fail(ERR.USEFUL_THROUGH_INVALID, 'usefulThrough must be ISO-8601 with the Asia/Manila offset +08:00');
      }
      var utMs = Date.parse(ut);
      if (isNaN(utMs) || new Date(utMs + MANILA_OFFSET_MS).toISOString().slice(0, 16) !== ut.slice(0, 16)) fail(ERR.USEFUL_THROUGH_INVALID, 'usefulThrough is not a valid calendar time');
      var now = clock.now();
      if (utMs <= now) fail(ERR.USEFUL_THROUGH_INVALID, 'usefulThrough must be in the future');
      if (utMs > now + maxUsefulThroughDays * 86400000) fail(ERR.USEFUL_THROUGH_INVALID, 'usefulThrough exceeds the ' + maxUsefulThroughDays + '-day maximum');

      if (!Array.isArray(body.changes) || !body.changes.length) fail(ERR.INVALID_PROPOSAL, 'changes must be a non-empty array');
      var totalCells = 0, parsed = [];
      var changes = body.changes.map(function (ch, i) {
        var where = { change: i };
        if (!ch || typeof ch !== 'object' || Array.isArray(ch)) fail(ERR.INVALID_PROPOSAL, 'change must be an object', where);
        var extra = Object.keys(ch).filter(function (k) { return k !== 'range' && k !== 'expected' && k !== 'proposed'; });
        if (extra.length) fail(ERR.INVALID_PROPOSAL, 'unknown change fields', { change: i, fields: extra });
        var r = parseA1(ch.range);
        if (!r) fail(ERR.INVALID_PROPOSAL, 'range must be A1 notation like B2 or B2:C4', where);
        if (!allowed.some(function (a) { return contains(a, r); })) fail(ERR.TARGET_NOT_ALLOWED, 'range is outside the allowlisted ranges', { change: i, range: ch.range });
        parsed.forEach(function (p) { if (overlaps(p, r)) fail(ERR.INVALID_PROPOSAL, 'overlapping ranges in one proposal', where); });
        parsed.push(r);
        totalCells += r.rows * r.cols;
        if (totalCells > wp.maxCells) fail(ERR.PAYLOAD_TOO_LARGE, 'proposal touches more than ' + wp.maxCells + ' cells');
        ['expected', 'proposed'].forEach(function (k) {
          var g = ch[k];
          if (!Array.isArray(g) || g.length !== r.rows) fail(ERR.INVALID_PROPOSAL, k + ' row count must match range', where);
          g.forEach(function (row, ri) {
            if (!Array.isArray(row) || row.length !== r.cols) fail(ERR.INVALID_PROPOSAL, k + ' column count must match range', where);
            row.forEach(function (cell, ci) {
              validateCell(cell, wp, { change: i, kind: k, row: ri, col: ci });
            });
          });
        });
        // No no-op cells: every cell must actually change. Keeps recovery classification unambiguous.
        ch.expected.forEach(function (row, ri) {
          row.forEach(function (cell, ci) {
            if (cellsEqual(cell, ch.proposed[ri][ci])) fail(ERR.INVALID_PROPOSAL, 'a cell has identical expected and proposed values', { change: i, row: ri, col: ci });
          });
        });
        return { range: ch.range, expected: clone(ch.expected), proposed: clone(ch.proposed) };
      });
      return { wp: wp, utMs: utMs, changes: changes };
    }

    // ----- reading current target state -----

    function readTarget(payload) {
      return payload.changes.map(function (ch) {
        return sheet.read(payload.workbookId, payload.sheetId, ch.range);
      });
    }

    // classify every cell against baseline (expected) / proposed
    function classify(payload, current) {
      var allBase = true, allProp = true, anyOther = false;
      payload.changes.forEach(function (ch, i) {
        ch.expected.forEach(function (row, ri) {
          row.forEach(function (_, ci) {
            var cur = current[i][ri][ci];
            var isBase = cellsEqual(cur, ch.expected[ri][ci]);
            var isProp = cellsEqual(cur, ch.proposed[ri][ci]);
            if (!isBase) allBase = false;
            if (!isProp) allProp = false;
            if (!isBase && !isProp) anyOther = true;
          });
        });
      });
      return { allBase: allBase, allProp: allProp, anyOther: anyOther };
    }

    // ----- status presentation -----

    function effectiveStatus(rec) {
      var now = clock.now();
      if ((rec.status === STATUS.PENDING || rec.status === STATUS.APPROVED || rec.status === STATUS.CONFLICT) && now > rec.payload.usefulThroughMs) {
        // APPLYING never expires: it must be reconciled, not silently dropped.
        return STATUS.EXPIRED;
      }
      return rec.status;
    }

    function publicView(rec, includeReviewer) {
      var v = {
        proposalId: rec.proposalId,
        status: effectiveStatus(rec),
        statusCode: rec.statusCode || null,
        workbookId: rec.payload.workbookId,
        sheetId: rec.payload.sheetId,
        submittedAt: formatManila(rec.payload.submittedAtMs),
        usefulThrough: formatManila(rec.payload.usefulThroughMs),
        timezone: 'Asia/Manila',
        decidedAt: rec.decidedAtMs ? formatManila(rec.decidedAtMs) : null,
        applied: rec.status === STATUS.APPLIED,
        appliedAt: rec.appliedAtMs ? formatManila(rec.appliedAtMs) : null,
        payloadSeal: rec.payloadSeal
      };
      if (includeReviewer) {
        v.reviewer = rec.reviewer || null;
        v.submitter = rec.payload.submitter;
        v.reason = rec.payload.reason;
        v.source = rec.payload.source;
        v.changes = rec.payload.changes;
      }
      return v;
    }

    // ===================== PUBLIC OPERATIONS =====================

    function submit(auth, body) {
      var principal = authenticateSubmitter(auth);
      var relayedBy = auth.method === 'verified_operator' ? auth.verifiedEmail.toLowerCase() : null;
      var cid = body && typeof body === 'object' ? body.clientRequestId : null;
      var bodySeal = crypto.hmac('body:' + canonicalize({ submitter: principal.id, relayedBy: relayedBy, body: body === undefined ? null : body }));
      return withLock(function () {
        // Idempotency first: an exact replay returns the original even if it would no longer validate (e.g. deadline passed).
        var prior = typeof cid === 'string' ? store.findByIdempotency(principal.id, cid) : null;
        if (prior && prior.bodySeal) {
          if (!constantTimeEqual(prior.bodySeal, bodySeal)) fail(ERR.IDEMPOTENCY_CONFLICT, 'clientRequestId was already used with a different proposal');
          var pv = publicView(prior, false); pv.duplicate = true;
          return pv;
        }
        var v = validateProposalBody(body, principal);
        var existing = prior;
        var payload = {
          schemaVersion: 1,
          clientRequestId: body.clientRequestId,
          submitter: principal.id, // derived from authentication, never from the body
          relayedBy: relayedBy, // sealed: the human who relayed
          workbookId: body.workbookId,
          sheetId: body.sheetId,
          changes: v.changes,
          reason: body.reason,
          source: body.source,
          submittedAtMs: null,
          usefulThroughMs: v.utMs
        };
        if (existing) {
          var cmp = clone(payload); cmp.submittedAtMs = existing.payload.submittedAtMs;
          if (!constantTimeEqual(sealPayload(cmp), existing.payloadSeal)) fail(ERR.IDEMPOTENCY_CONFLICT, 'clientRequestId was already used with a different proposal');
          var dv = publicView(existing, false); dv.duplicate = true;
          return dv;
        }
        payload.submittedAtMs = clock.now();
        var rec = {
          proposalId: 'prop_' + ports.newId(),
          recordVersion: 1,
          status: STATUS.PENDING,
          statusCode: null,
          payload: payload,
          payloadSeal: sealPayload(payload),
          bodySeal: bodySeal, // HMAC of the exact request, for idempotent replay
          updatedAtMs: payload.submittedAtMs
        };
        appendAudit('proposal_submitted', rec.proposalId, { type: 'submitter', id: principal.id }, { payloadSeal: rec.payloadSeal });
        store.putProposal(rec);
        var out = publicView(rec, false); out.duplicate = false;
        return out;
      });
    }

    function getStatus(auth, proposalId) {
      var principal = authenticateSubmitter(auth);
      var rec = getProposalOrNull(proposalId);
      // Unknown and not-yours are indistinguishable.
      if (!rec || rec.payload.submitter !== principal.id) fail(ERR.NOT_FOUND, 'proposal not found');
      return publicView(rec, false);
    }

    function getReviewView(ctx, proposalId) {
      var email = requireReviewerCtx(ctx);
      var rec = getProposalOrNull(proposalId);
      if (!rec) fail(ERR.NOT_FOUND, 'proposal not found');
      authorizeReviewer(email, rec.payload.workbookId, null);
      verifyProposalSeal(rec);
      var view = publicView(rec, true);
      view.current = readTarget(rec.payload);
      view.baselineMatches = classify(rec.payload, view.current).allBase;
      return view;
    }

    function listForReview(ctx) {
      var email = requireReviewerCtx(ctx);
      var r = registry.getReviewer(email);
      if (!r) fail(ERR.REVIEWER_NOT_AUTHORIZED, 'not a registered reviewer');
      if (r.status !== 'active') fail(ERR.REVIEWER_REVOKED, 'reviewer access is revoked');
      return store.listProposals().filter(function (rec) {
        return (r.workbooks || []).indexOf(rec.payload.workbookId) !== -1;
      }).map(function (rec) { return publicView(rec, false); });
    }

    function decide(ctx, proposalId, decision, payloadSeal) {
      var email = requireReviewerCtx(ctx);
      if (decision !== 'APPROVE' && decision !== 'REJECT') fail(ERR.INVALID_PROPOSAL, 'decision must be APPROVE or REJECT');
      return withLock(function () {
        var rec = getProposalOrNull(proposalId);
        if (!rec) fail(ERR.NOT_FOUND, 'proposal not found');
        var submitter = registry.getSubmitter(rec.payload.submitter);
        if (!submitter) fail(ERR.SUBMITTER_NOT_AUTHORIZED, 'submitter is not in the registry; proposal cannot be decided');
        authorizeReviewer(email, rec.payload.workbookId, submitter, rec.payload.relayedBy);
        verifyProposalSeal(rec);
        if (!constantTimeEqual(String(payloadSeal), rec.payloadSeal)) {
          fail(ERR.STALE_REVIEW, 'the reviewed payload does not match the stored proposal; reload and review again');
        }
        if (rec.status !== STATUS.PENDING) {
          fail(ERR.INVALID_STATE, 'proposal is ' + rec.status + ' and cannot be decided');
        }
        var now = clock.now();
        if (now > rec.payload.usefulThroughMs) {
          appendAudit('proposal_expired', rec.proposalId, { type: 'system', id: 'engine' }, {});
          rec.status = STATUS.EXPIRED; rec.statusCode = ERR.PROPOSAL_EXPIRED; saveProposal(rec);
          fail(ERR.PROPOSAL_EXPIRED, 'proposal passed its useful-through time');
        }
        if (submitter.status !== 'active') fail(ERR.SUBMITTER_REVOKED, 'submitter is revoked; proposal cannot be decided');

        if (decision === 'REJECT') {
          var rej = { proposalId: rec.proposalId, payloadSeal: rec.payloadSeal, decision: 'REJECT', reviewer: email, decidedAtMs: now };
          rej.seal = sealApproval(rej);
          rec.status = STATUS.REJECTED; rec.statusCode = null; rec.reviewer = email; rec.decidedAtMs = now;
          recordDecision(rec, rej, 'proposal_rejected', email);
          return publicView(rec, false);
        }

        // APPROVE: baseline must match NOW, otherwise a fresh proposal is required.
        var current = readTarget(rec.payload);
        if (!classify(rec.payload, current).allBase) {
          appendAudit('proposal_conflict', rec.proposalId, { type: 'system', id: 'engine' }, { at: 'decision' });
          rec.status = STATUS.CONFLICT; rec.statusCode = ERR.TARGET_CONFLICT; saveProposal(rec);
          fail(ERR.TARGET_CONFLICT, 'target cells changed since the proposal baseline; a fresh proposal is required');
        }
        var apr = { proposalId: rec.proposalId, payloadSeal: rec.payloadSeal, decision: 'APPROVE', reviewer: email, decidedAtMs: now };
        apr.seal = sealApproval(apr);
        rec.status = STATUS.APPROVED; rec.statusCode = null; rec.reviewer = email; rec.decidedAtMs = now;
        recordDecision(rec, apr, 'proposal_approved', email);

        var wp = workbookPolicy(rec.payload.workbookId);
        if (!wp.applyEnabled) {
          rec.statusCode = ERR.APPLY_DISABLED; saveProposal(rec);
          return publicView(rec, false);
        }
        return applyLocked(rec);
      });
    }

    /**
     * Persist a decision, then audit it. If the audit cannot be written, roll the decision back so the
     * audit never claims a decision that did not take effect, and no decision exists without its audit.
     * If the rollback itself fails, apply still refuses: it requires an audited approval (see applyLocked).
     */
    function recordDecision(rec, decisionRecord, event, email) {
      store.putApproval(decisionRecord);
      try { saveProposal(rec); } catch (e) {
        try { store.deleteApproval(rec.proposalId); } catch (ignore) { /* an unaudited approval is never applied */ }
        throw e;
      }
      try {
        appendAudit(event, rec.proposalId, { type: 'reviewer', id: email }, { payloadSeal: rec.payloadSeal, approvalSeal: decisionRecord.seal });
      } catch (e) {
        try {
          store.deleteApproval(rec.proposalId);
          rec.status = STATUS.PENDING; rec.statusCode = null; delete rec.reviewer; delete rec.decidedAtMs;
          saveProposal(rec);
        } catch (ignore) { /* apply will still refuse an unaudited approval */ }
        throw e;
      }
    }

    /** Re-attempt application of an already-approved or interrupted proposal. Authorization is re-derived from the sealed approval, not from the caller. */
    function retryApply(ctx, proposalId) {
      var email = requireReviewerCtx(ctx);
      return withLock(function () {
        var rec = getProposalOrNull(proposalId);
        if (!rec) fail(ERR.NOT_FOUND, 'proposal not found');
        var submitter = registry.getSubmitter(rec.payload.submitter);
        if (!submitter) fail(ERR.SUBMITTER_NOT_AUTHORIZED, 'submitter is not in the registry');
        authorizeReviewer(email, rec.payload.workbookId, submitter, rec.payload.relayedBy);
        if (rec.status !== STATUS.APPROVED && rec.status !== STATUS.APPLYING) fail(ERR.INVALID_STATE, 'proposal is ' + rec.status + '; only APPROVED or APPLYING can be retried');
        return applyLocked(rec);
      });
    }

    /** Must be called with the lock held. Never takes identity from a caller. */
    function applyLocked(rec) {
      var payload = rec.payload;
      var terminalBlock = function (code, msg) {
        try { appendAudit('apply_blocked', rec.proposalId, { type: 'system', id: 'engine' }, { code: code }); } catch (e) { /* still block */ }
        if (rec.status === STATUS.APPLYING) {
          // A write may already have started: surface it as FAILED/needs-reconciliation, not as a clean block.
          rec.status = STATUS.FAILED; rec.statusCode = ERR.RECONCILIATION_REQUIRED;
          saveProposal(rec);
          return fail(ERR.RECONCILIATION_REQUIRED, 'a write may have begun and a security check now blocks completion (' + code + '); inspect target cells and submit a fresh proposal');
        }
        rec.status = STATUS.BLOCKED_SECURITY; rec.statusCode = code; saveProposal(rec);
        return fail(code, msg);
      };

      // 1. payload integrity
      try { verifyProposalSeal(rec); } catch (e) { return terminalBlock(ERR.INTEGRITY_FAILED, 'payload integrity check failed'); }

      // 2. sealed approval by a human reviewer, bound to this exact payload
      var apr = store.getApproval(rec.proposalId);
      if (!apr || apr.decision !== 'APPROVE' || apr.payloadSeal !== rec.payloadSeal || !constantTimeEqual(sealApproval(apr), apr.seal)) {
        return terminalBlock(ERR.APPROVAL_INVALID, 'no valid sealed approval for this payload');
      }

      // 3. reviewer and submitter still authorized right now (revocation between approval and apply blocks)
      var submitter = registry.getSubmitter(payload.submitter);
      try {
        if (!submitter) throw new ApprovalError(ERR.SUBMITTER_NOT_AUTHORIZED, 'submitter missing');
        authorizeReviewer(apr.reviewer, payload.workbookId, submitter, payload.relayedBy);
      } catch (e) {
        return terminalBlock(e.code || ERR.REVIEWER_NOT_AUTHORIZED, 'approving reviewer is no longer authorized; re-review required');
      }
      if (!submitter || submitter.status !== 'active') return terminalBlock(ERR.SUBMITTER_REVOKED, 'submitter is revoked');

      // 4. target policy (re-evaluated, allowlist may have changed)
      var wp = workbookPolicy(payload.workbookId);
      if (!wp.applyEnabled) { rec.statusCode = ERR.APPLY_DISABLED; saveProposal(rec); fail(ERR.APPLY_DISABLED, 'automatic application is disabled for this workbook'); }
      var sheetCfg = wp.sheets[payload.sheetId];
      if (!sheetCfg) return terminalBlock(ERR.TARGET_NOT_ALLOWED, 'sheet no longer allowlisted');
      var allowed = (sheetCfg.allowedRanges || []).map(parseA1).filter(Boolean);
      var inAllow = payload.changes.every(function (ch) { var r = parseA1(ch.range); return r && allowed.some(function (a) { return contains(a, r); }); });
      if (!inAllow) return terminalBlock(ERR.TARGET_NOT_ALLOWED, 'range no longer allowlisted');

      // 5. audit log chain must verify before we rely on it (environmental: retryable)
      var priorEvents;
      try {
        verifyAuditChain();
        priorEvents = audit.all().filter(function (e) { return e.proposalId === rec.proposalId; });
      } catch (e) {
        if (e instanceof ApprovalError) throw e;
        fail(ERR.AUDIT_UNAVAILABLE, 'audit log could not be read; nothing was changed');
      }
      var audited = priorEvents.some(function (e) { return e.event === 'proposal_approved' && e.data && e.data.approvalSeal === apr.seal; });
      if (!audited) return terminalBlock(ERR.APPROVAL_INVALID, 'approval has no matching audit record');
      var completed = priorEvents.some(function (e) { return e.event === 'apply_completed'; });
      var intent = priorEvents.filter(function (e) { return e.event === 'apply_intent'; })[0] || null;
      if (completed) { // audit is the source of truth for completion
        if (rec.status !== STATUS.APPLIED) { rec.status = STATUS.APPLIED; rec.statusCode = null; rec.appliedAtMs = rec.appliedAtMs || clock.now(); saveProposal(rec); }
        return publicView(rec, false);
      }

      // 6. expiry (not applicable once a write may already have begun)
      // Only a durably recorded APPLYING state means a write may have begun; intent alone may precede a failed state save.
      var writeMayHaveBegun = !!intent && rec.status === STATUS.APPLYING;
      if (!writeMayHaveBegun && clock.now() > payload.usefulThroughMs) {
        appendAudit('proposal_expired', rec.proposalId, { type: 'system', id: 'engine' }, { at: 'apply' });
        rec.status = STATUS.EXPIRED; rec.statusCode = ERR.PROPOSAL_EXPIRED; saveProposal(rec);
        fail(ERR.PROPOSAL_EXPIRED, 'proposal expired before application');
      }

      // 7. exclusive-writer guarantee must be demonstrably in force NOW (environmental: retryable)
      if (wp.requireExclusiveWriter) {
        var ex;
        try { ex = sheet.verifyExclusiveWriter(payload.workbookId, payload.sheetId, payload.changes.map(function (c) { return c.range; })); } catch (e) { ex = { ok: false, reason: 'verification error' }; }
        if (!ex || ex.ok !== true) {
          rec.statusCode = ERR.EXCLUSIVITY_NOT_ESTABLISHED; saveProposal(rec);
          fail(ERR.EXCLUSIVITY_NOT_ESTABLISHED, 'exclusive-writer protection could not be verified: ' + ((ex && ex.reason) || 'unknown'));
        }
      }

      // 8. compare live cells to the reviewed baseline, with crash-reconciliation
      var current = readTarget(payload);
      var cls = classify(payload, current);

      if (!intent) {
        if (!cls.allBase) {
          appendAudit('apply_conflict', rec.proposalId, { type: 'system', id: 'engine' }, {});
          rec.status = STATUS.CONFLICT; rec.statusCode = ERR.TARGET_CONFLICT; saveProposal(rec);
          fail(ERR.TARGET_CONFLICT, 'target cells no longer match the reviewed baseline; a fresh proposal is required');
        }
        // Durable intent BEFORE the write. If this fails, nothing is written.
        appendAudit('apply_intent', rec.proposalId, { type: 'writer', id: 'engine' }, {
          opId: 'op_' + ports.newId(), reviewer: apr.reviewer, baseline: baselineOf(payload), planned: plannedOf(payload)
        });
        rec.status = STATUS.APPLYING; rec.statusCode = null; saveProposal(rec);
      } else {
        // Resuming after an interruption: every cell must be exactly baseline or exactly proposed.
        if (cls.anyOther) {
          rec.status = STATUS.FAILED; rec.statusCode = ERR.RECONCILIATION_REQUIRED; saveProposal(rec);
          appendAudit('apply_reconcile_failed', rec.proposalId, { type: 'system', id: 'engine' }, {});
          fail(ERR.RECONCILIATION_REQUIRED, 'target state is neither baseline nor proposed; investigate and submit a fresh proposal');
        }
        rec.status = STATUS.APPLYING; saveProposal(rec);
      }

      // 9. write only cells still at baseline (idempotent resume); never touch anything else
      if (!cls.allProp) {
        try {
          payload.changes.forEach(function (ch, i) {
            var needs = current[i].some(function (row, ri) { return row.some(function (cell, ci) { return !cellsEqual(cell, ch.proposed[ri][ci]); }); });
            if (needs) sheet.write(payload.workbookId, payload.sheetId, ch.range, clone(ch.proposed));
          });
        } catch (e) {
          // State stays APPLYING; a retry reconciles from actual cell contents.
          fail(ERR.WRITE_FAILED, 'write did not complete; retry will reconcile before writing again');
        }
      }

      // 10. read-back verification
      var after = readTarget(payload);
      var okAll = payload.changes.every(function (ch, i) { return gridsEqual(after[i], ch.proposed); });
      if (!okAll) {
        rec.status = STATUS.FAILED; rec.statusCode = ERR.READBACK_MISMATCH; saveProposal(rec);
        try { appendAudit('apply_verify_failed', rec.proposalId, { type: 'writer', id: 'engine' }, {}); } catch (e) { /* surfaced via status */ }
        fail(ERR.READBACK_MISMATCH, 'cells did not match the approved values after writing; investigate');
      }

      // 11. completion record; if this fails the state stays APPLYING and a retry completes it
      appendAudit('apply_completed', rec.proposalId, { type: 'writer', id: 'engine' }, { reviewer: apr.reviewer, result: baselineOf({ changes: payload.changes.map(function (c) { return { range: c.range, expected: c.proposed }; }) }) });
      rec.status = STATUS.APPLIED; rec.statusCode = null; rec.appliedAtMs = clock.now();
      saveProposal(rec);
      return publicView(rec, false);
    }

    function baselineOf(p) { return p.changes.map(function (c) { return { range: c.range, cells: c.expected }; }); }
    function plannedOf(p) { return p.changes.map(function (c) { return { range: c.range, cells: c.proposed }; }); }

    /** Housekeeping: persist EXPIRED for lapsed proposals. No reminders are sent. */
    function expireDue() {
      return withLock(function () {
        var n = 0;
        store.listProposals().forEach(function (rec) {
          if ((rec.status === STATUS.PENDING || rec.status === STATUS.APPROVED || rec.status === STATUS.CONFLICT) && clock.now() > rec.payload.usefulThroughMs) {
            appendAudit('proposal_expired', rec.proposalId, { type: 'system', id: 'engine' }, { at: 'sweep' });
            rec.status = STATUS.EXPIRED; rec.statusCode = ERR.PROPOSAL_EXPIRED; saveProposal(rec); n++;
          }
        });
        return { expired: n };
      });
    }

    return {
      submit: submit, getStatus: getStatus, listForReview: listForReview, getReviewView: getReviewView,
      decide: decide, retryApply: retryApply, expireDue: expireDue, verifyAuditChain: verifyAuditChain
    };
  }

  var api = {
    STATUS: STATUS, ERR: ERR, ApprovalError: ApprovalError, createEngine: createEngine,
    canonicalize: canonicalize, formatManila: formatManila, parseA1: parseA1
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else global.DotsApprovalEngine = api;
})(this);
