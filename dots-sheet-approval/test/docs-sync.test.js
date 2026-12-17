'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ERR, STATUS } = require('../src/engine.js');
const doc = fs.readFileSync(path.join(__dirname, '..', 'references', 'interface.md'), 'utf8');

test('every error code and status is documented in interface.md', () => {
  for (const c of Object.values(ERR)) assert.ok(doc.includes('`' + c + '`'), 'undocumented error code ' + c);
  for (const s of Object.values(STATUS)) assert.ok(doc.includes('`' + s + '`'), 'undocumented status ' + s);
});

test('required deliverable files exist', () => {
  for (const f of ['SKILL.md', 'README.md', 'references/onboarding.md', 'references/interface.md', 'references/security.md', 'references/operations.md', 'docs/adr-001-architecture.md', 'docs/handoff.md', 'VERSION']) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', f)), f + ' missing');
  }
});
