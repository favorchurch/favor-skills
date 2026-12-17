/**
 * Dots Sheet Approval — Apps Script adapter for the REVIEW/APPLY web app (v0.1.1)
 *
 * STATUS: UNEXECUTED REFERENCE IMPLEMENTATION. Nothing in this file has been run
 * against Google. See ../../docs/handoff.md ("Tests that remain blocked").
 *
 * Deployment model (docs/adr-001): a STANDALONE project (not bound to the workbook),
 * owned by the writer identity, deployed "Execute as: me", "Access: within domain".
 * Reviewers are VIEWERS of the workbook and have NO access to this project, so they can
 * neither edit this code nor run it as the owner outside the allowlisted entrypoints.
 *
 * Install order (see references/operations.md): copy ../../src/engine.js as 00_engine.gs
 * and ../../src/entrypoints.js as 01_entrypoints.gs, then this file as Code.gs.
 *
 * Script Properties (set by the human administrator in the script editor; never in the sheet):
 *   HMAC_KEY      random >= 32 bytes, base64      (integrity + credential seals)
 *   WORKBOOK_ID   id of the synthetic workbook
 *   CONFIG_JSON   engine config (see fixtures/config.example.json)
 *   REGISTRY_JSON submitters/reviewers/admins (credential seals only, never credentials)
 *
 * RULES FOR THIS FILE
 *  - Only the six functions in PUBLIC_ENTRYPOINTS are top-level without a trailing underscore.
 *    Everything else ends with "_" so google.script.run cannot call it.
 *  - Identity is Session.getActiveUser().getEmail(). If it is blank, the engine denies.
 *    NEVER substitute getEffectiveUser() or a trigger owner as reviewer identity.
 *  - No installable triggers are used. Application happens inside the reviewer's own
 *    decision execution, under the script lock.
 */

var TABS_ = { proposals: 'Proposals', approvals: 'Approvals', audit: 'Audit', mirror: 'Proposed Changes' };

function props_() { return PropertiesService.getScriptProperties(); }
function workbook_() { return SpreadsheetApp.openById(props_().getProperty('WORKBOOK_ID')); }
function json_(key) { return JSON.parse(props_().getProperty(key) || 'null'); }

function ports_() {
  var key = props_().getProperty('HMAC_KEY');
  if (!key) throw new Error('HMAC_KEY not configured');
  var ss = workbook_();
  var registry = json_('REGISTRY_JSON');
  return {
    clock: { now: function () { return Date.now(); } },
    newId: function () { return Utilities.getUuid().replace(/-/g, ''); },
    crypto: {
      hmac: function (m) {
        var sig = Utilities.computeHmacSha256Signature(Utilities.newBlob(m).getBytes(), Utilities.base64Decode(key)); // (byte[], byte[]) overload; UNVERIFIED on real Google
        return sig.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
      }
    },
    lock: {
      run: function (ms, fn) {
        var lock = LockService.getScriptLock();
        if (!lock.tryLock(ms)) { var e = new Error('lock timeout'); e.name = 'LockTimeout'; throw e; }
        try { return fn(); } finally { lock.releaseLock(); }
      }
    },
    anchor: anchorPort_(),
    store: storePort_(ss),
    audit: auditPort_(ss),
    sheet: sheetPort_(ss),
    registry: {
      listSubmitters: function () { return registry.submitters; },
      getSubmitter: function (id) { return (registry.submitters.filter(function (s) { return s.id === id; })[0]) || null; },
      getReviewer: function (email) {
        if (!Object.prototype.hasOwnProperty.call(registry.reviewers, email)) return null; // no prototype-key lookups
        var r = registry.reviewers[email]; return r ? Object.assign({ email: email }, r) : null;
      }
    }
  };
}

// ---- storage: one row per record; column A = id, column B = JSON. Tabs are protected (owner-only). ----
function tab_(ss, name) { var s = ss.getSheetByName(name); if (!s) throw new Error('missing tab ' + name); return s; }
function findRow_(sh, id) {
  var n = sh.getLastRow(); if (n < 2) return -1;
  var ids = sh.getRange(2, 1, n - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (ids[i][0] === id) return i + 2;
  return -1;
}
function storePort_(ss) {
  function all_(name) {
    var sh = tab_(ss, name), n = sh.getLastRow(); if (n < 2) return [];
    return sh.getRange(2, 2, n - 1, 1).getValues().map(function (r) { return JSON.parse(r[0]); });
  }
  function put_(name, id, rec) {
    var sh = tab_(ss, name), row = findRow_(sh, id), js = JSON.stringify(rec);
    if (js.length > 49000) throw new Error('record too large');
    if (row < 0) sh.appendRow([id, js]); else sh.getRange(row, 2).setValue(js);
    SpreadsheetApp.flush();
  }
  return {
    getProposal: function (id) { var sh = tab_(ss, TABS_.proposals), r = findRow_(sh, id); return r < 0 ? null : JSON.parse(sh.getRange(r, 2).getValue()); },
    putProposal: function (rec) { put_(TABS_.proposals, rec.proposalId, rec); },
    listProposals: function () { return all_(TABS_.proposals); },
    findByIdempotency: function (sid, cid) { return all_(TABS_.proposals).filter(function (r) { return r.payload.submitter === sid && r.payload.clientRequestId === cid; })[0] || null; },
    getApproval: function (id) { var sh = tab_(ss, TABS_.approvals), r = findRow_(sh, id); return r < 0 ? null : JSON.parse(sh.getRange(r, 2).getValue()); },
    putApproval: function (a) { put_(TABS_.approvals, a.proposalId, a); },
    deleteApproval: function (id) { var sh = tab_(ss, TABS_.approvals), r = findRow_(sh, id); if (r > 0) { sh.deleteRow(r); SpreadsheetApp.flush(); } }
  };
}
// External head anchor for the audit chain. Lives in Script Properties, which reviewers/viewers cannot edit,
// so deleting tail rows from the Audit tab is detected by verifyAuditChain().
function anchorPort_() {
  return {
    get: function () { var v = props_().getProperty('AUDIT_ANCHOR'); return v ? JSON.parse(v) : null; },
    set: function (a) { props_().setProperty('AUDIT_ANCHOR', JSON.stringify(a)); }
  };
}
function auditPort_(ss) {
  return {
    last: function () { var sh = tab_(ss, TABS_.audit), n = sh.getLastRow(); return n < 2 ? null : JSON.parse(sh.getRange(n, 2).getValue()); },
    append: function (e) { tab_(ss, TABS_.audit).appendRow([e.seq, JSON.stringify(e)]); SpreadsheetApp.flush(); }, // append-only by convention + HMAC chain
    all: function () { var sh = tab_(ss, TABS_.audit), n = sh.getLastRow(); return n < 2 ? [] : sh.getRange(2, 2, n - 1, 1).getValues().map(function (r) { return JSON.parse(r[0]); }); }
  };
}

// ---- target sheet access (typed cells) ----
function sheetById_(ss, gid) {
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) if (String(sheets[i].getSheetId()) === String(gid)) return sheets[i];
  throw new Error('unknown sheetId');
}
function sheetPort_(ss) {
  return {
    read: function (wb, gid, a1) {
      if (wb !== ss.getId()) throw new Error('workbook mismatch');
      var r = sheetById_(ss, gid).getRange(a1), vals = r.getValues(), fs = r.getFormulas();
      return vals.map(function (row, i) { return row.map(function (v, j) {
        if (fs[i][j]) return { t: 'formula', v: fs[i][j] };
        if (v === '' || v === null) return { t: 'empty' };
        if (typeof v === 'number') return { t: 'number', v: v };
        if (typeof v === 'boolean') return { t: 'boolean', v: v };
        return { t: 'string', v: String(v) }; // Date objects etc. are treated as non-matching by design via String()
      }); });
    },
    write: function (wb, gid, a1, cells) {
      if (wb !== ss.getId()) throw new Error('workbook mismatch');
      var r = sheetById_(ss, gid).getRange(a1);
      // ONE typed batchUpdate (Advanced Sheets service, updateCells). Each cell carries an explicit type, so Sheets
      // does not parse strings as user input ("Jan 5", "(123)", "007" stay text) and formulas go in the same request.
      // The engine's coercion heuristic remains as defence in depth; read-back still verifies. UNVERIFIED on real Google.
      var rows = cells.map(function (row) {
        return { values: row.map(function (c) {
          if (c.t === 'empty') return {};
          var uev = c.t === 'string' ? { stringValue: c.v } : c.t === 'number' ? { numberValue: c.v }
            : c.t === 'boolean' ? { boolValue: c.v } : c.t === 'formula' ? { formulaValue: c.v } : null;
          if (!uev) throw new Error('unknown cell type');
          return { userEnteredValue: uev };
        }) };
      });
      Sheets.Spreadsheets.batchUpdate({ requests: [{ updateCells: {
        range: { sheetId: Number(gid), startRowIndex: r.getRow() - 1, endRowIndex: r.getLastRow(),
          startColumnIndex: r.getColumn() - 1, endColumnIndex: r.getLastColumn() },
        rows: rows, fields: 'userEnteredValue'
      } }] }, ss.getId());
      SpreadsheetApp.flush();
    },
    /**
     * Demonstrates (does not assume) exclusivity: every target range must be covered by a protection that
     * (a) disallows domain edit and (b) lists no editors except the writer identity. The OWNER can always
     * edit protected ranges (Google docs), so the owner account IS the writer and must not be used interactively.
     * UNVERIFIED against Google: see docs/handoff.md.
     */
    verifyExclusiveWriter: function (wb, gid, ranges) {
      var sheet = sheetById_(ss, gid), writer = Session.getEffectiveUser().getEmail().toLowerCase();
      var owner = ss.getOwner() ? ss.getOwner().getEmail().toLowerCase() : '';
      if (!owner || owner !== writer) return { ok: false, reason: 'writer identity is not the workbook owner' };
      function exclusive_(p) {
        return !p.isWarningOnly() && !p.canDomainEdit() &&
          p.getEditors().every(function (u) { return u.getEmail().toLowerCase() === writer; });
      }
      function overlapsRange_(a, b) { // a, b: Range
        return !(a.getLastRow() < b.getRow() || b.getLastRow() < a.getRow() || a.getLastColumn() < b.getColumn() || b.getLastColumn() < a.getColumn());
      }
      // 1) the state tabs must be fully protected (sheet-level, no unprotected holes)
      var stateTabs = [TABS_.proposals, TABS_.approvals, TABS_.audit];
      for (var t = 0; t < stateTabs.length; t++) {
        var sp = tab_(ss, stateTabs[t]).getProtections(SpreadsheetApp.ProtectionType.SHEET)[0];
        if (!sp || !exclusive_(sp) || sp.getUnprotectedRanges().length) return { ok: false, reason: 'state tab ' + stateTabs[t] + ' is not exclusively protected' };
      }
      // 2) every target range must be inside an exclusive protection that does not exempt it
      var sheetProt = sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET)[0] || null;
      var rangeProts = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE);
      for (var i = 0; i < ranges.length; i++) {
        var target = sheet.getRange(ranges[i]), covered = false;
        if (sheetProt && exclusive_(sheetProt)) {
          covered = !sheetProt.getUnprotectedRanges().some(function (u) { return overlapsRange_(u, target); });
        }
        if (!covered) {
          covered = rangeProts.some(function (p) {
            if (!exclusive_(p)) return false;
            var pr = p.getRange();
            return pr.getRow() <= target.getRow() && pr.getColumn() <= target.getColumn() &&
              pr.getLastRow() >= target.getLastRow() && pr.getLastColumn() >= target.getLastColumn();
          });
        }
        if (!covered) return { ok: false, reason: 'range ' + ranges[i] + ' is not covered by an exclusive protection' };
      }
      return { ok: true };
    }
  };
}

function entry_() {
  var E = DotsApprovalEngine, X = DotsApprovalEntrypoints;
  var engine = E.createEngine(ports_(), json_('CONFIG_JSON'));
  return X.createEntrypoints(engine, {
    activeUserEmail: function () { return Session.getActiveUser().getEmail(); }, // blank => engine denies
    onInternalError: function (e) { console.error('INTERNAL_ERROR: ' + (e && e.name) + ': ' + (e && e.message)); } // no payloads/secrets
  });
}

// ===== PUBLIC SURFACE (google.script.run). Exactly these six, no more. =====
function submitProposal(request) { return entry_().submitProposal(request); }
function getProposalStatus(request) { return entry_().getProposalStatus(request); }
function reviewList() { return entry_().reviewList(); }
function reviewGet(proposalId) { return entry_().reviewGet(proposalId); }
function reviewDecide(proposalId, decision, payloadSeal) { return entry_().reviewDecide(proposalId, decision, payloadSeal); }
function reviewRetryApply(proposalId) { return entry_().reviewRetryApply(proposalId); }

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Review').setTitle('Proposed Changes — review')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}
