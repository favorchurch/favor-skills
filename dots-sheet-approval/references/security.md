# Security model (v0.1.1)

Principle: favor, humans authorize and approve; engineering builds and tests; agents submit within delegated capability; a controlled writer applies only independently approved changes. **Fail closed** whenever identity, integrity or concurrency cannot be established.

## Separate actions (never interchangeable)

Installing a skill ≠ authenticating an identity ≠ authorizing an operation ≠ activating a connection ≠ approving a proposal ≠ applying a change ≠ deploying code. Installing the Dots skill grants nothing; the registry (administrator-controlled Script Properties) is the only place authority is granted.

## Roles and effective permissions

| Role | Identity | May | May not |
|---|---|---|---|
| Dots - Shared | AI agent (account-level, see limits) | submit; read **own** status | decide, read others, touch the workbook, reach reviewer functions |
| Other AI submitters | none yet | nothing | everything |
| Favor reviewer | human, domain session | list/read/decide proposals for granted workbooks | decide own/operated proposals; edit the writer; edit store tabs |
| Automation writer | script owner identity | apply a sealed, approved, validated change | decide, accept caller-asserted identity |
| Favor administrator | human | edit registry/config, revoke, deploy | decide proposals unless **also** listed as reviewer |
| Engineering | humans + agents | build, test, prepare PRs | hold registry/key/owner roles by virtue of engineering |

## Controls

1. **Identity from the platform only.** The human who relayed a submission is recorded in the sealed payload (`relayedBy`) and can never decide it; a proposal whose submitter is missing from the registry cannot be decided. Submitter identity = authenticated principal; body fields naming a submitter are rejected. Reviewer identity = `Session.getActiveUser()`; blank ⇒ `REVIEWER_IDENTITY_MISSING`. `getEffectiveUser()` is never reviewer identity (static test pins this).
2. **Every callable entrypoint authorizes itself.** The exposed surface is an exact allowlist (tested); extra arguments are ignored; identity cannot be passed in.
3. **Apply derives authority from the record.** A sealed approval (HMAC over proposal id, payload seal, decision, reviewer, time) bound to the exact payload; re-checks reviewer and submitter status, allowlist and expiry at execution.
4. **Payload integrity.** HMAC-SHA256 seal with a server-held key (Script Properties). Reviewer approves a specific seal (`STALE_REVIEW` otherwise).
5. **Audit-before-write.** `apply_intent` is persisted before any target write; completion after verified read-back. Audit is append-only by convention, hash-chained and HMAC-sealed, and its head is anchored outside the sheet (Script Property `AUDIT_ANCHOR`) with a two-phase pending→committed marker, so edits **and deletion of the newest row** are detected, and nothing is appended on top of a tampered head. Decisions are saved first and audited second; if the audit fails the decision is rolled back, and apply additionally requires an audit entry carrying the approval's seal, so an unaudited approval can never cause a write. Intent alone never exempts an expired proposal: only a durably recorded `APPLYING` state does.
6. **Idempotent, reconcilable apply.** Cells must each be exactly baseline or proposed on resume; anything else ⇒ `FAILED/RECONCILIATION_REQUIRED`.
7. **Exclusive-writer gate.** Apply refuses unless protection that excludes all other editors is verified now. This is the only defence for the read→write window (see below).
8. **No triggers, no public endpoint** in this build.
9. **Injection and look-alike hardening.** Strings starting `= + - @` refused; strings Sheets would coerce are refused (so the written value equals the approved value); control/zero-width/bidi characters refused in all text; formulas off by default and never cross-sheet; `IMPORT*`/`IMAGE`/`HYPERLINK`/URLs denied; the review page shows values JSON-escaped via `textContent` so invisible differences are visible.

## Concurrency, honestly

LockService only serializes script runs. Nothing in Sheets prevents an unrelated edit between our final read and our write; read-back cannot detect an overwrite of a value that was changed in that window and then replaced by ours. The engine therefore **refuses to apply** unless exclusivity is demonstrated. For a human-edited tab exclusivity cannot be established ⇒ no automatic application (non-applying mode). The mock test "KNOWN LIMIT" demonstrates the undetected-overwrite case so nobody mistakes the lock for a CAS.

## Submitter credential limits

ChatGPT Business gives no cryptographic per-Dot identity. Any scheme here authenticates a *holder of a credential or an operator session*, i.e. the **Dots - Shared account**, not an individual Dot. Credentials: store only HMAC seals; never in URLs, repo, logs, cells or handoffs; rotate on any suspicion. Apps Script web apps cannot read headers, so a bearer secret would travel in a POST body and requires an internet-public endpoint, which needs separate explicit authorization (not built).

## Revocation

- Submitter: set `status:"revoked"` in `REGISTRY_JSON` (immediate; also blocks approved-but-unapplied proposals).
- Reviewer: same; an approval by a since-revoked reviewer will not apply (`BLOCKED_SECURITY`), re-review required.
- Everything: set `applyEnabled:false` (global kill for writes), then undeploy the web app (Deploy → Manage deployments → Archive).
- Key rotation: replace `HMAC_KEY`; all existing seals/credentials become invalid by design (open proposals must be resubmitted, credentials re-issued).
- No installable triggers exist, so there is nothing else to disable. If one is ever added, record which principal created it (it runs as its creator).

## Rollback

Each apply stores baseline and result in the audit entries (`apply_intent.baseline`). To roll back, file a **fresh proposal** whose `expected` is the applied value and `proposed` is the old baseline; it goes through normal review. Version history in Sheets is the human backstop.

## Audit receipt design

Each entry: `seq, tsMs, event, proposalId, actor{type,id}, data, prevSeal, seal`. A receipt for a change = the `proposal_submitted`, `proposal_approved`, `apply_intent`, `apply_completed` entries, giving payload seal, verified reviewer email, baseline, planned and resulting cells, and timestamps. Verify with `verifyAuditChain()`.

## Residual risks

1. Read→write window on non-exclusive tabs (above).
1b. The bearer credential has no human attached: if a reviewer also holds a bearer credential the engine cannot know. Administrators must list every human who can use a credential in `operatorEmails`.
2. The owner always bypasses protection; the writer identity is a high-value account (MFA, no interactive use).
3. Store tabs are readable by Viewers; seals prevent forgery, not disclosure.
4. HMAC key in Script Properties is visible to anyone with project edit access; restrict project editors to administrators.
5. Audit append-only is conventional; deletion/edit is detected (chain + external anchor), not prevented. Anyone who can edit Script Properties can also move the anchor.
6. Account-level submitter identity; a compromised operator session can submit (but never approve).
7. Unknown Google behaviours listed in ADR-001 until Stage B tests run.
8. Scale (review nit, not fixed): every call opens the workbook and scans store tabs; apply verifies the whole audit chain inside the lock. Fine for a pilot, but linear growth against the 6-minute execution cap needs indexing/archiving before production.
9. The connector in the engineering harness can write Sheets with `techsupport@` authority; it is outside this design and must not be used as an apply path.
