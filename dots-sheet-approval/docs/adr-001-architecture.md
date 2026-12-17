# ADR-001 — Architecture for the Dots Sheet Approval workflow

- Status: **Proposed** (needs founder decisions D1–D6 below before any Google resource is created)
- Date: 2026-11-29 · Implementation version: 0.1.0
- Deciders: Favor founder(s); engineering prepared this record.

## Context

AI agents (first: Dots - Shared on ChatGPT Business) should propose exact spreadsheet changes. A human reviewer decides. A controlled writer applies only the approved change, verifies it, and records an audit trail. Preflight rounds 1–2 found: Drive/Sheets connectors can write with the full authority of `techsupport@` (no file-level restriction), **no Apps Script connector**, no usable Google Cloud credentials, no verified second human reviewer, and no deployed Favor runtime that Sheets work could reuse.

## What the Google docs establish (read 2026-11-29)

| Claim | Source | Status |
|---|---|---|
| "Collaborators who have edit access to a container can view, edit, and run its bound script"; bound scripts share the container's access list | developers.google.com/apps-script/guides/bound | **Verified** |
| Simple triggers such as `onOpen` run only for users who can edit; "they don't run if a file is opened in read-only (view or comment) mode" | …/guides/triggers | **Verified** |
| Installable triggers "always run under the account of the person who created them" | …/triggers/installable | **Verified** |
| `Session.getActiveUser().getEmail()` can be blank when policies don't allow it; restrictions "generally do not apply" when the user is in the same Workspace domain or is the developer | …/reference/base/session | **Verified, with "generally"** → must fail closed on blank |
| Script lock: no two executions at once "regardless of the identity of the user" | …/reference/lock/lock-service | **Verified** — says nothing about non-script edits |
| Server functions ending in `_` are private to `google.script.run`; undeclared-at-top-level/library functions are not callable | …/guides/html/communication | **Verified**; "every other top-level function is callable" is implied |
| "The spreadsheet owner is always able to edit protected ranges and sheets" | …/reference/spreadsheet/protection | **Verified** |
| Web app event object has no headers field | …/guides/web | **Verified by absence** |
| Whether a *non-owner script editor* can change what an owner-run deployment executes | not stated | **UNKNOWN** |
| Whether a script running as the owner bypasses protection | not stated | **UNKNOWN** (assume yes) |
| Whether domain-restricted web-app users need any access to the script project | sharing guide returned 404 | **UNKNOWN** → Stage B test |
| LockService wait limits | not stated on the page read | **UNKNOWN** |

## The critical issue: bound script + Editor reviewers

Edit access to the workbook implies edit access to its bound script (verified). A script that runs with the owner's authority and sits where reviewers can edit it is a **privilege-escalation path**: an Editor-reviewer, or anyone holding Editor, could change the writer logic. Whether that edit reaches an already-deployed owner-run version is unknown, and the requirement is to *prove* it cannot. We cannot. Protected ranges don't help: the script runs as the owner, who always bypasses them.

Dropping reviewers to Viewer/Commenter closes the editing hole but breaks the UI: `onOpen` does not run for them (verified), so there is no custom menu or sidebar. Hence **Option A fails both ways**: Editor reviewers can edit the writer; non-editor reviewers cannot use it.

## Options

### A. Bound Apps Script — **rejected**
Cannot show reviewers are unable to edit/invoke the writer (Editors can), and removing Editor removes the in-workbook UI. Not acceptable under "accept only if you can prove…".

### B. Separately controlled, standalone Apps Script web app — **recommended**
- Standalone project (not container-bound) owned by the **writer identity**. Deployed *Execute as: me*, *Access: within domain*. Reviewers are **Viewers** of the workbook and have **no access to the project**: they cannot edit the writer, and the only way to cause a write is the allowlisted entrypoints.
- Reviewer identity = `Session.getActiveUser().getEmail()` of a same-domain user; blank ⇒ denied. No triggers: application runs inside the reviewer's own decision execution under the script lock, so there is no trigger-creator-identity confusion.
- Records (`Proposals`, `Approvals`, `Audit`) live in protected tabs; every record is HMAC-sealed with a key in Script Properties (not in the sheet), approvals are bound to the exact payload seal, and the audit is a hash-chained, HMAC-sealed log. Store editors without the key cannot forge approvals.
- Every entrypoint independently enforces authorization (verified in `test/entrypoints.test.js`); apply never takes identity from a caller, it re-derives it from the sealed approval and re-checks the registry at execution time.
- **Product tradeoff (decision D2):** approval happens on a **review page**, not inside the sheet. The `Proposed Changes` tab is a read-only mirror with a link to the page. In-sheet Approve/Reject buttons for non-editors are not possible with Apps Script.
- **Not yet proven** (Stage B tests): domain-only web app access for users with no project access; blank `getActiveUser` behaviour for real reviewers; lock behaviour; protection behaviour for the owner-run script.

### C. Reuse Favor integration infrastructure (rock-mcp / rock-security) — **deferred**
rock-mcp offers an Auth0 OAuth proxy with PKCE, scopes, user-JWT passthrough and write-safety patterns. That is the only candidate that could give ChatGPT Business a *verifiable per-connector identity* and header access. But it is a Rock-API service with Rock scopes; using it for Sheets means building a new Sheets path with a Google service account (no GCP access exists today, and rock-security §3.9 requires a register row, vaulted key and rotation). These repos are **pattern sources only**; we copied patterns (preview-by-default, reason required, allowlists, audit, fail-closed, agents can't self-authorize), no code or permissions. Revisit when a per-agent identity is required.

### D. Non-applying fallback — **implemented as a mode**
`applyEnabled:false` per workbook: submissions, human decisions, status and audit all work; target cells are never written. This is an **incomplete pilot**, not automatic application.

## Concurrency: is an enforceable exclusive writer possible?

- `LockService` serializes *script executions only* (verified). It cannot stop a human or another API client from editing a cell. Sheets offers no cell-level compare-and-swap. Read-before-write and read-back narrow the window; they do not close it. `test/engine.test.js` pins this in "KNOWN LIMIT".
- An exclusive writer **is** achievable for a tab where the only principal able to edit is the owner/writer: whole-tab or range protection with domain-edit off and no listed editors, everyone else Viewer. The engine **refuses to apply** unless `sheet.verifyExclusiveWriter` reports this at execution time (`requireExclusiveWriter`, default true).
- Consequence: on a tab humans edit freely, exclusivity cannot be established, so the safe behaviour is **no automatic apply**. (D3) For the synthetic pilot Target tab this is fine. For production, either (a) restrict human edits on the approved cells to this workflow, or (b) accept best-effort detection with a documented residual window by explicitly setting `requireExclusiveWriter:false`. We do not recommend (b) silently.
- The owner always bypasses protection, so the writer account must not be used interactively. A shared functional account like `techsupport@` weakens this; a dedicated writer account is better (D1).

## Submitter identity: what can actually be authenticated

Apps Script web apps cannot read headers, and an internet-public endpoint ("Anyone") is needed for a server-to-server caller with no Google session. ChatGPT Business gives no cryptographic per-Dot identity we can verify. A shared bearer secret authenticates **the holder of the secret, not an individual Dot**, and a public endpoint needs separate explicit authorization (it is **not** built or enabled here). So:

1. Pilot channel: **verified operator relay**. An authorized Favor human, signed in on the domain, submits on behalf of Dots; the platform session proves who relayed. Recorded principal is `dots-shared`; the relaying operator can never decide that proposal (tested).
2. Later (decision D4): a bearer-credential intake (engine supports it; credential stored as an HMAC seal, revocable, never in URLs/sheets/repo; documented as account-level identity) behind explicitly authorized public hosting, or Option C for OAuth-grade identity.

## Decision

Adopt **Option B** staged: B1 non-applying + operator relay → B2 apply enabled on the synthetic Target only after real-Google tests pass → later C or bearer intake. Keep D as the permanent safe default.

## Consequences

- Engineering delivered: engine, entrypoints, fixtures, 59 offline tests, Apps Script adapter (parse-checked, **unexecuted**), docs.
- No Google resource exists. Stage A/B need the founder decisions below; Apps Script must be installed by a human (no connector).
- Reviewers use an external page (tradeoff D2), not an in-sheet button.

## Founder decisions required

- **D1** Who is the writer/owner identity (dedicated account vs `techsupport@`), who controls it, and its MFA arrangement.
- **D2** Accept review-on-a-page (B) instead of in-sheet approval.
- **D3** Exclusivity policy for production sheets (restrict human edits vs accept best-effort).
- **D4** Submitter channel after the pilot: operator relay only / bearer intake (needs public-endpoint authorization) / Option C.
- **D5** Named independent human reviewer(s) and administrator, kept distinct from the Dots operator.
- **D6** Confirm Workspace policy allows domain-only web apps and that reviewers can be Viewers.
