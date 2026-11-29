# Handoff packet — Dots Sheet Approval v0.1.0

Date: 2026-11-29 · Branch: `claude/favor-dots-sheet-preflight-r2-r68gz7` · Status: see the final line.

## 1. Engineering

- Repository: `favorchurch/favor-skills`, module `dots-sheet-approval/`, implementation version **0.1.0**.
- PR: **none created.** See "Repository delivery".
- Commit / patch: see "Repository delivery".
- Architecture decision and alternatives: `docs/adr-001-architecture.md` (A rejected, **B recommended**, C deferred, D implemented as `applyEnabled:false`).
- Test commands: `cd dots-sheet-approval && npm test` · `npm run scan` · `npm run dry-run`.

### Repository delivery

Preflight facts (verified this session): local checkout clean on the development branch at `7cd2a70`, equal to `origin/main`; `git ls-remote` reads succeed; `check_repo_access` reports the push gate **`push_denied` (refused)** for this session's credential, while the account listing reports `can_push:true` for other repositories. Metadata permission and actual authenticated push are therefore different things here. No permissions or credentials were changed. See the end of this file for the push attempt result and patch location.

## 2. Testing evidence (reported separately; nothing below is counted twice)

| Class | Result |
|---|---|
| **Mock/unit (offline, injected fake ports)** | **75 tests, 75 pass** (`npm test`, Node 22, no network). Covers every scenario in the requirement table plus regressions for review findings. |
| **Static source checks on the Apps Script adapter** | Parse check + `test/adapter-static.test.js` (exact public surface, no triggers, `DOMAIN` access, scopes, no `innerHTML`). Reads text only. **Not execution.** |
| **Real Google Sheets integration** | **0 executed. All BLOCKED** (no workbook, no Apps Script connector, no deployment authorized). |
| **Authentication tests (real identities)** | **0 executed. BLOCKED.** Mock: bearer/operator/forged ctx covered offline. |
| **Authorization-denial tests (real Google)** | **0 executed. BLOCKED.** Mock coverage exists for reviewer/self-approval/revocation/allowlist denial. |
| **Concurrency & retry (real Google)** | **0 executed. BLOCKED.** Mock covers partial write, crash-before-completion, reconcile, lock timeout, conflict. The in-window overwrite is pinned as a **KNOWN LIMIT**. |
| **Mutation sanity check** | Six hand mutations (skip approval seal, skip exclusivity, ignore exclusivity result, allow self-approval, skip apply baseline check, trust ctx without source) each made the suite fail. One-off manual run, not automated. |
| **Regression check of review fixes** | 8 of the 11 tests in `test/review-findings.test.js` fail against the pre-fix engine and pass now (the other 3 are controls). |
| **Secret scan** | Pattern scan clean. gitleaks is not installed here, so the stronger scan has **not** run. |

### Requirement table → test mapping (mock)

Valid submission, valid approval, rejection, expired, changed target cell, unauthorized reviewer, missing reviewer identity, submitter approving, duplicate request, retry after partial failure, concurrent modification, altered payload, revoked submitter, revoked reviewer, wrong workbook/range, unavailable audit store, unauthorized privileged entry point, direct approval-logic invocation: all in `test/engine.test.js` and `test/entrypoints.test.js`.

## 3. Sandbox

- Resources created: **none.** No folder, workbook, project, OAuth client, service account, deployment, trigger or sharing change.
- Verified connector facts (preflight rounds 1–2): `techsupport@favor.church` owns 0 spreadsheets, has 2 read-only shared sheets that must stay untouched, Gmail connected but out of scope, write-capable Drive/Sheets tools exist (untested), no Apps Script connector, no usable gcloud credentials. Connector breadth is **not** file-level isolation.
- Required accounts/roles (D1, D5): writer/owner identity, ≥1 independent human reviewer (Viewer on workbook, no project access), administrator, Dots operator distinct from reviewers, an unauthorized-tester account for denial tests.
- Procedure: `references/operations.md`.

## 4. Dots integration

Skill: `SKILL.md` (inactive until activated). Setup: `references/onboarding.md`. Contract, samples, status and error codes: `references/interface.md`. Offline walkthrough: `npm run dry-run`. Identity limit: Dots - Shared is one account-level identity; ChatGPT Business gives no verifiable per-Dot identity.

## 5. Governance

Permission matrix, boundaries, audit receipt, revocation, trigger disablement, rollback and residual risks: `references/security.md`. Writer identity = script owner (D1). Reviewer = domain session via `getActiveUser`, verified only in Stage B.

## 6. Engineering review

See "Review findings" below.

## 7. Review findings (independent adversarial review, `/code-review` skill was not used)

Review method: a separate read-only reviewer agent was given the code but not my conclusions; it ran scratch probes against the mock ports. Its report is model output; each item below was reproduced by test or marked as unverifiable offline.

| # | Finding | Disposition |
|---|---|---|
| 1 | Expired approval could still write when an orphan `apply_intent` existed (state save failed after intent) | **Fixed** + test F1 (expiry now skipped only for durable `APPLYING`) |
| 2 | Engine and Sheets disagree on string cells (`"007"`, `TRUE`, dates, `""`): wrote a different value then FAILED | **Fixed in engine** (coercible strings, empty strings, invisible chars refused) + test F2. Adapter behaviour still **unverified on real Google** |
| 3 | `verifyExclusiveWriter` ignored unprotected holes and unprotected state tabs | **Fixed in adapter source** (unexecuted; only parse/static-checked) |
| 4 | Audit tail truncation undetected | **Fixed** via external anchor (`AUDIT_ANCHOR`) + tests F4/F4b. Anyone editing Script Properties can still move the anchor |
| 5 | A security block after a partial write hid it as `BLOCKED_SECURITY` | **Fixed** (reported as `FAILED/RECONCILIATION_REQUIRED`) + test F5 |
| 6 | Self-approval holes: relaying human not sealed; missing submitter skipped operator check | **Fixed** (`relayedBy` sealed; missing submitter denied) + tests F6b/F6c. **Residual:** a bearer-credential holder is unknown to the engine unless listed in `operatorEmails` |
| 7 | Review UI hid invisible differences | **Fixed** (text hygiene in engine; UI shows JSON-escaped values) |
| 8 | Formula writes were two calls (non-atomic) | **Fixed in adapter source** (single `setValues`), unexecuted |
| 9 | Formulas could read store tabs (`=Approvals!B2`) | **Fixed** (no cross-sheet refs) + test F9 |
| 10 | Performance/reliability: full scans per call, silent INTERNAL_ERROR, no UI failure handler | **Partly fixed** (error logger hook, UI failure handlers). **Open:** linear scans; documented as a pilot-scale limit |
| extra | CONFLICT proposals could be re-approved if cells reverted | **Fixed** + test |
| extra | `Date.parse` accepts impossible dates; HMAC overload mixed types; prototype-key registry lookup | **Fixed** (calendar round-trip; byte[] overload, still unverified; `hasOwnProperty`) |

Unverifiable offline (carry into Stage B): `setValues` coercion edge cases, `getFormulas` normalization, Date/duration cells (read as `Date`, never match a baseline, so those cells cannot be edited), spilled array formulas, `getActiveUser` blank cases, `getOwner()` on shared drives, whether `DotsApprovalEngine` members are reachable via `google.script.run`, owner bypass of protection.

**Not claimed by the tests:** the fakes never coerce types, `verifyExclusiveWriter` is stubbed offline, the lock fake proves no concurrency, and the static adapter checks are text greps.

## 8. Outstanding blockers and founder actions

1. **Repo delivery:** an org admin must add `favor-skills` to the Claude GitHub App's repository access, then push the branch (or apply the patch/bundle below). Until then there is **no PR**.
2. **Decisions D1–D6** in ADR-001 (writer identity, review-on-a-page tradeoff, exclusivity policy for human-edited sheets, submitter channel, named independent reviewer/administrator, Workspace policy).
3. **Stage A authorization** (exactly one folder + one workbook) and **Stage B** human install of the Apps Script, then run the 11 real-identity tests in `references/operations.md`.
4. Install gitleaks (or confirm CI secret scanning) so a stronger scan than the pattern scan runs.
5. Keep `applyEnabled:false` until the real-Google tests pass.

## 9. Disposition

**READY_FOR_SANDBOX_AUTHORIZATION** together with **BLOCKED_REPO_ACCESS** and **BLOCKED_IDENTITY** (no independently authenticated reviewer or unauthorized-tester identity exists, so real authorization tests cannot run). Not `READY_FOR_REVIEW`: no real Google integration test has passed, and the exclusive-writer guarantee is unproven outside mocks. Not `BLOCKED_SECURITY_DESIGN`: a design that enforces the guarantees exists (ADR-001 Option B), gated on the unproven items above.

## 10. Follow-up v0.1.1 — fixes for the `/code-review` findings on PR #8

Findings were posted by the repo owner's review of draft PR #8 (medium effort). Each fix has a regression test in `test/pr8-review.test.js`; **10 of its 14 tests fail on the PR #8 code and pass now** (the other 4 are controls/defence-in-depth). Suite: **89 tests, 89 pass** (mock ports only).

| # | Finding | Disposition |
|---|---|---|
| 1 | Cross-tab guard bypassable (`INDIRECT`/`CHAR(33)`, named ranges) | **Fixed**: formula deny-list replaced with a tokenizing allowlist |
| 2 | Deleting newest audit row looked like a pending write; seq reused | **Fixed**: two-phase anchor (pending→committed); append refused on a tampered head |
| 3 | `Jan 5`, `(123)` pass validation but Sheets converts them | **Fixed twice**: wider heuristic in the engine, and the adapter now writes **typed** cells via one `updateCells` request (Advanced Sheets service) so Sheets does not parse strings. Adapter behaviour **unverified on real Google** |
| 4 | Sheets rewrites formula text → false FAILED | **Fixed** in comparison (case/space-insensitive outside string literals). Real normalization rules **unverified** |
| 5 | Generic error claimed "nothing was changed" | **Fixed**: now says the outcome is unknown; check status |
| 6 | Decision audited before saved → phantom approval if save failed | **Fixed**: save first, audit second, roll back on failure; apply requires an audited approval |
| 7 (nit) | Whole audit verified inside lock each apply | **Not fixed**; documented pilot-scale limit |
| 8 (nit) | Operator email match case-sensitive | **Fixed** |
| 9 (nit) | Reviewer without `workbooks` crashed list | **Fixed** |
| 10 (nit) | Exact replay after deadline returned an error | **Fixed**: returns the original (status `EXPIRED`, `duplicate:true`) |
| owner note | Dry-run ends APPLIED because the mock enables apply | **Clarified**: dry-run now prints that the mock config enables apply and the real default is off |

Unchanged: nothing has run on real Google; Stage A/B and D1–D6 still need founder authorization.
