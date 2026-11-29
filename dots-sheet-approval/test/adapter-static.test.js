'use strict';
// STATIC checks on the Apps Script adapter source. These parse text only; they do NOT execute
// the adapter and are not Google integration evidence.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PUBLIC_ENTRYPOINTS } = require('../src/entrypoints.js');

const dir = path.join(__dirname, '..', 'apps-script', 'review-app');
const gs = fs.readFileSync(path.join(dir, 'Code.gs'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'appsscript.json'), 'utf8'));
const code = gs.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('only the allowlisted entrypoints (+doGet) are top-level non-underscore functions', () => {
  const names = [...code.matchAll(/^function ([A-Za-z0-9_]+)/gm)].map((m) => m[1]).filter((n) => !n.endsWith('_'));
  assert.deepEqual(names.sort(), [...PUBLIC_ENTRYPOINTS, 'doGet'].sort());
});

test('no installable triggers, no public (ANYONE) access, no effective-user identity', () => {
  assert.ok(!/ScriptApp\.newTrigger|ScriptApp\.getProjectTriggers/.test(code));
  assert.equal(manifest.webapp.access, 'DOMAIN');
  assert.equal(manifest.webapp.executeAs, 'USER_DEPLOYING');
  assert.ok(/getActiveUser\(\)\.getEmail\(\)/.test(code));
  // getEffectiveUser is allowed ONLY inside the exclusivity check, never as reviewer identity.
  const uses = [...code.matchAll(/getEffectiveUser/g)].length;
  assert.equal(uses, 1);
  assert.ok(/activeUserEmail:\s*function \(\) \{ return Session\.getActiveUser/.test(code));
});

test('manifest requests only spreadsheets + email scopes', () => {
  assert.deepEqual(manifest.oauthScopes.sort(), ['https://www.googleapis.com/auth/spreadsheets', 'https://www.googleapis.com/auth/userinfo.email']);
});

test('review page renders untrusted text without innerHTML', () => {
  const html = fs.readFileSync(path.join(dir, 'Review.html'), 'utf8');
  assert.ok(!/innerHTML|document\.write|eval\(/.test(html));
});

test('adapter hardening markers are present (static; behaviour unverified until real Google tests)', () => {
  assert.ok(/getUnprotectedRanges\(\)/.test(code), 'exclusivity check must consider unprotected holes');
  assert.ok(/hasOwnProperty\.call\(registry\.reviewers/.test(code), 'registry lookup must not use prototype keys');
  assert.ok(/AUDIT_ANCHOR/.test(code), 'audit anchor must live in Script Properties');
  assert.ok(!/setFormulas|\.setValues\(/.test(code), 'target writes must be one typed updateCells request, not parse-as-input setValues');
  assert.ok(/updateCells/.test(code) && /stringValue/.test(code) && /formulaValue/.test(code), 'typed write must be used');
  assert.deepEqual(manifest.dependencies.enabledAdvancedServices.map((x) => x.serviceId), ['sheets']);
  assert.ok(/deleteApproval/.test(code), 'decision rollback needs deleteApproval');
  assert.ok(/stateTabs/.test(code), 'state tabs must be verified as protected');
});

test('no alternate function definitions leak extra callable names', () => {
  assert.ok(!/^(var|let|const)\s+[A-Za-z0-9]+\s*=\s*function/m.test(code), 'top-level function expressions would be uncallable-by-allowlist-test blind spots');
  assert.ok(!/(this|globalThis)\.[A-Za-z0-9_]+\s*=/.test(code));
});
