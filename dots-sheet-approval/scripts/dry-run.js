#!/usr/bin/env node
'use strict';
// Offline synthetic walkthrough using MOCK ports. Not Google integration evidence.
const { makeWorld, proposalBody, S } = require('../test/helpers/fakes.js');
const w = makeWorld();
console.log('MOCK RUN: in-memory ports, applyEnabled=true in this mock config only. Real default (fixtures/config.example.json) is applyEnabled:false. Not Google evidence.');
const show = (label, v) => console.log('\n## ' + label + '\n' + JSON.stringify(v, null, 2));
w.user = '';
const submitted = w.entry.submitProposal({ credential: 'dot-test-credential-0123456789-abcdef', proposal: proposalBody(w) });
show('1. submit_sheet_change_proposal -> response', submitted);
show('2. get_sheet_change_proposal_status -> response', w.entry.getProposalStatus({ credential: 'dot-test-credential-0123456789-abcdef', proposalId: submitted.data.proposalId }));
w.user = 'reviewer@favor.example';
const rv = w.entry.reviewGet(submitted.data.proposalId);
show('3. reviewer view (live cells + baselineMatches)', { baselineMatches: rv.data.baselineMatches, current: rv.data.current, changes: rv.data.changes, reason: rv.data.reason });
show('4. reviewer approves (identity from platform session, not request)', w.entry.reviewDecide(submitted.data.proposalId, 'APPROVE', rv.data.payloadSeal));
show('5. audit trail', w.auditLog.map((e) => ({ seq: e.seq, event: e.event, actor: e.actor })));
show('6. submitter sees', w.entry.getProposalStatus({ credential: 'dot-test-credential-0123456789-abcdef', proposalId: submitted.data.proposalId }));
console.log('\nB2 now:', JSON.stringify(w.grid.get('B2')));
