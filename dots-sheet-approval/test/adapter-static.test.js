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
