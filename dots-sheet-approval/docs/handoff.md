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
| **Mock/unit (offline, injected fake ports)** | `npm test` passes; see "Results" for counts. Covers every scenario in the requirement table. |
| **Static source checks on the Apps Script adapter** | Parse check + `test/adapter-static.test.js` (exact public surface, no triggers, `DOMAIN` access, scopes, no `innerHTML`). Reads text only. **Not execution.** |
| **Real Google Sheets integration** | **0 executed. All BLOCKED** (no workbook, no Apps Script connector, no deployment authorized). |
| **Authentication tests (real identities)** | **0 executed. BLOCKED.** Mock: bearer/operator/forged ctx covered offline. |
| **Authorization-denial tests (real Google)** | **0 executed. BLOCKED.** Mock coverage exists for reviewer/self-approval/revocation/allowlist denial. |
| **Concurrency & retry (real Google)** | **0 executed. BLOCKED.** Mock covers partial write, crash-before-completion, reconcile, lock timeout, conflict. The in-window overwrite is pinned as a **KNOWN LIMIT**. |
| **Mutation sanity check** | Six hand mutations (skip approval seal, skip exclusivity, ignore exclusivity result, allow self-approval, skip apply baseline check, trust ctx without source) each made the suite fail. One-off manual run, not automated. |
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
