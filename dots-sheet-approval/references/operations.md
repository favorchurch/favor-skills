# Operations runbook (v0.1.1)

Nothing below has been executed. Each stage needs the founder authorization listed in `docs/adr-001-architecture.md` (D1–D6). The engineering harness has **no Apps Script connector**; a human performs Stage B in a browser.

## Stage A — create the synthetic workbook (authorization required)

Pre-conditions confirmed in writing: named human for the owner account (ownership + MFA), named independent reviewer account, acceptance of the connector's residual reach, permission to create exactly **one folder and one workbook**, whether to share with the reviewer (Viewer).

1. Folder `Dots Approval Sandbox (synthetic)`; workbook `Dots Approval Pilot - Synthetic` with tabs `Target`, `Proposed Changes`, `Proposals`, `Approvals`, `Audit`. Fabricated data from `fixtures/target-baseline.json`. Never copy Favor data; never touch the two pre-existing shared sheets.
2. Verify with `get_file_permissions` and metadata: owner, `visibility` private, no inherited sharing, folder not in a shared drive.
3. Headers on `Proposals`/`Approvals`/`Audit`: A = id, B = record JSON.
4. Protect `Proposals`, `Approvals`, `Audit`, `Proposed Changes`, and `Target!B2:D10` (domain edit **off**, no extra editors).
5. Record the workbook id and the gid of `Target` (this is `sheetId`).

Do not create Apps Script, triggers, OAuth clients or service accounts in Stage A. A reviewer Viewer grant is a separate decision.

## Stage B — install the review app (human, separate authorization)

| Item | Value |
|---|---|
| Script ownership | writer identity (D1), standalone project (not bound) |
| Execution principal | owner ("Execute as: me") |
| OAuth scopes | `spreadsheets`, `userinfo.email` only |
| Deployment visibility | within the Favor domain only. **Never "Anyone".** |
| Who can edit the script | the writer owner and named administrators only. **No reviewers.** |
| Who can invoke public functions | domain users who pass registry checks (6 functions, allowlisted) |
| Triggers | none. If ever added, record the creating principal |
| Reviewer identity | `Session.getActiveUser().getEmail()`; blank ⇒ denied |

Steps:
1. script.google.com → New project (as the writer owner). Paste `src/engine.js` as `00_engine.gs`, `src/entrypoints.js` as `01_entrypoints.gs`, and `apps-script/review-app/{Code.gs,Review.html,appsscript.json}`. Enable the **Advanced Google Sheets service (v4)** (Services → Google Sheets API); the manifest declares it. It is used for the single typed `updateCells` write.
2. Project Settings → Script Properties: `HMAC_KEY` (`openssl rand -base64 32`; paste, never commit), `WORKBOOK_ID`, `CONFIG_JSON` (copy of `fixtures/config.example.json` with the real ids and **`applyEnabled:false`**), `REGISTRY_JSON` (no credential seals needed for operator relay).
3. Deploy → New deployment → Web app → Execute as *Me*, access *within domain*.
4. Share the workbook: reviewer **Viewer** only. Do not share the Apps Script project with reviewers.

### Integration tests to run with separate identities (all currently BLOCKED)

1. Reviewer (Viewer, no project access) can open the web app. *(unknown today)*
2. Reviewer `getActiveUser().getEmail()` is non-blank; a non-domain/signed-out user is refused.
3. Operator submits; proposal appears; target unchanged.
4. Operator tries `reviewDecide` → `SELF_APPROVAL_DENIED`; stranger → `REVIEWER_NOT_AUTHORIZED`.
5. Viewer attempts to edit `Target`, `Proposals`, `Approvals`, `Audit` → refused by Sheets.
6. Viewer cannot open or edit the Apps Script project.
7. `verifyExclusiveWriter` returns ok only with the protections above; returns not-ok after removing one.
8. Approve with `applyEnabled:false` → `APPROVED`, no write. Enable apply on the synthetic workbook → `APPLIED` with audit and read-back.
9. Edit a target cell by hand between submit and approve → `CONFLICT`.
10. Lock timeout under two simultaneous decisions; confirm behaviour.
11. Revoke reviewer in registry → next decide denied.

Keep `applyEnabled:false` until 1–11 pass and are recorded in `docs/handoff.md`.

## Revoke / disable / roll back

See `security.md`. Fast path: `applyEnabled:false` → archive the deployment → revoke registry entries → rotate `HMAC_KEY`.

## Releasing code

`cd dots-sheet-approval && npm test && npm run scan`. Code deploy to Apps Script is a manual paste by the owner (no automation exists); record the `VERSION` deployed.
