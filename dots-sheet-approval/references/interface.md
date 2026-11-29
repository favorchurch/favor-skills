# Interface contract (v0.1.1)

The submitter sees exactly two operations. They are provider-neutral: any authorized agent adapter maps them to its own tool wrapper.

| Contract name | Adapter entrypoint |
|---|---|
| `submit_sheet_change_proposal` | `submitProposal(request)` |
| `get_sheet_change_proposal_status` | `getProposalStatus(request)` |

Reviewer-only operations (`reviewList`, `reviewGet`, `reviewDecide`, `reviewRetryApply`) are **not** part of the agent contract and are unreachable with a submitter identity.

All responses: `{ "ok": true, "data": {...} }` or `{ "ok": false, "error": { "code": "...", "message": "...", "details": {...}? } }`.

## submit_sheet_change_proposal

Request: `{ "proposal": { ... } }` plus the platform-authenticated identity (operator session, or a credential supplied out of band by the adapter — never inside `proposal`).

```json
{
  "proposal": {
    "clientRequestId": "demo-0001-a",
    "workbookId": "<allowlisted workbook id>",
    "sheetId": "1001",
    "changes": [
      { "range": "C3",
        "expected": [[{ "t": "number", "v": 4 }]],
        "proposed": [[{ "t": "number", "v": 5 }]] }
    ],
    "reason": "Group A count corrected after recount",
    "source": "recount-sheet-001",
    "usefulThrough": "2026-12-05T18:00:00+08:00"
  }
}
```

Rules (strict; unknown fields are rejected, so `submitter`, `status`, `proposalId` can never be supplied):

- `clientRequestId` 8–64 chars `[A-Za-z0-9_-]`: idempotency key. Same key + same payload returns the same proposal with `duplicate:true`; same key + different payload is `IDEMPOTENCY_CONFLICT`. An exact replay returns the original record even after its deadline (status `EXPIRED`), rather than a validation error.
- `sheetId` is the numeric gid, allowlisted per workbook. `range` is A1 (`B2` or `B2:C4`) inside an allowlisted range; no whole rows/columns; ranges in one proposal may not overlap; ≤ 10 cells by default.
- Text hygiene: `reason`, `source` and string cells may not contain control, zero-width or bidi characters, newlines, or leading/trailing whitespace, and strings may not begin with an apostrophe. Empty strings are refused (use `{"t":"empty"}`). Strings Sheets would auto-convert (digits/dates/times/currency/percent-like text, month-name dates such as `Jan 5`, accounting negatives such as `(123)`, `true`/`false`) are refused (use a typed cell). The adapter additionally writes every cell with an explicit type, so Sheets never parses strings as input. Violations are `INVALID_PROPOSAL`.
- Cells are typed: `{"t":"empty"}`, `{"t":"string","v":""}`, `{"t":"number","v":0}`, `{"t":"boolean","v":true}`, `{"t":"formula","v":"=…"}`. Strings starting with `= + - @` or control whitespace are refused. Formulas are refused unless the workbook enables them. Enabled formulas are checked against an **allowlist**: functions `SUM AVERAGE MIN MAX COUNT COUNTA ROUND ROUNDUP ROUNDDOWN ABS IF AND OR NOT LEN UPPER LOWER TRIM CONCATENATE`, same-sheet A1 references, numbers, double-quoted strings, `TRUE`/`FALSE` and operators. Everything else (e.g. `INDIRECT`, `CHAR`, `OFFSET`, `IMPORT*`, named ranges, `Sheet!A1`, quoted sheet names) is `FORMULA_NOT_ALLOWED`. Formula text is compared case- and space-insensitively outside string literals, because Sheets rewrites it (`=sum(c2:c5)` → `=SUM(C2:C5)`).
- `expected` is the baseline the submitter believes is in the cells. Every cell must differ between `expected` and `proposed` (no no-op cells).
- `usefulThrough` must carry the explicit offset `+08:00` (Asia/Manila), be a real calendar time, be in the future, and be ≤ 30 days out.
- Limits: reason ≤ 500, source ≤ 500, strings ≤ 1000, whole proposal ≤ 20000 characters.

Success response (`status` is `PENDING`; **no target cell has changed**):

```json
{ "ok": true, "data": {
  "proposalId": "prop_…", "status": "PENDING", "statusCode": null,
  "workbookId": "…", "sheetId": "1001",
  "submittedAt": "2026-12-01T00:00:00+08:00", "usefulThrough": "2026-12-05T18:00:00+08:00",
  "timezone": "Asia/Manila", "decidedAt": null, "applied": false, "appliedAt": null,
  "payloadSeal": "<hex>", "duplicate": false } }
```

## get_sheet_change_proposal_status

Request: `{ "proposalId": "prop_…" }` plus authenticated identity. Returns the same shape. A proposal that does not exist and a proposal owned by someone else are indistinguishable (`NOT_FOUND`). The submitter never sees reviewer identity, other proposals, or the stored changes.

## Statuses

| Status | Meaning |
|---|---|
| `PENDING` | Awaiting a human decision. |
| `APPROVED` | A verified human approved. **Not applied** (`applied:false`); `statusCode:"APPLY_DISABLED"` or a retryable blocker may explain. |
| `APPLYING` | A durable apply intent exists; a write may have begun. Needs reconcile/retry by a reviewer. Never silently expires. |
| `APPLIED` | Written, read-back verified, completion audited. Only this status means cells changed. |
| `REJECTED` | A human rejected. No write. |
| `EXPIRED` | Past `usefulThrough` before application. Kept in history; no reminders. |
| `CONFLICT` | Target cells no longer match the reviewed baseline. A fresh proposal is required; a CONFLICT proposal cannot be re-approved. |
| `FAILED` | Read-back mismatch, unreconcilable state, or a security block that arrived after a write may have begun (`RECONCILIATION_REQUIRED`). Inspect the target cells; fresh proposal needed. |
| `BLOCKED_SECURITY` | Integrity/approval/authorization check failed. Terminal until an administrator investigates. |

## Error codes

| Code | Meaning |
|---|---|
| `UNAUTHENTICATED` | Missing, malformed or unrecognized credentials/identity. |
| `SUBMITTER_REVOKED` | The submitter identity was revoked. |
| `SUBMITTER_NOT_AUTHORIZED` | Submitter not granted this workbook. |
| `REVIEWER_IDENTITY_MISSING` | No platform-verified human identity (blank/forged/non-session). |
| `REVIEWER_NOT_AUTHORIZED` | Not a registered reviewer for this workbook. |
| `REVIEWER_REVOKED` | Reviewer access revoked. |
| `SELF_APPROVAL_DENIED` | Submitter or its operator tried to decide. |
| `INVALID_PROPOSAL` | Schema/shape violation, unknown fields, no-op, overlap. |
| `TARGET_NOT_ALLOWED` | Workbook, sheet or range not allowlisted. |
| `FORMULA_NOT_ALLOWED` | Formula/injection policy violation. |
| `PAYLOAD_TOO_LARGE` | A size limit was exceeded. |
| `USEFUL_THROUGH_INVALID` | Bad, past, over-long or non-Manila timestamp. |
| `IDEMPOTENCY_CONFLICT` | Request key reused with a different payload. |
| `NOT_FOUND` | Unknown or not visible. |
| `INVALID_STATE` | Operation not valid in the current status. |
| `PROPOSAL_EXPIRED` | Past `usefulThrough`. |
| `STALE_REVIEW` | Reviewer's payload seal ≠ stored proposal. |
| `TARGET_CONFLICT` | Cells differ from the reviewed baseline. |
| `INTEGRITY_FAILED` | Payload does not match its seal. |
| `APPROVAL_INVALID` | No valid sealed approval bound to this payload. |
| `APPLY_DISABLED` | Automatic application is off (non-applying mode). |
| `EXCLUSIVITY_NOT_ESTABLISHED` | Exclusive-writer protection could not be verified. |
| `AUDIT_UNAVAILABLE` | Audit could not be written/read; nothing was changed (or state left `APPLYING`). |
| `AUDIT_INTEGRITY_FAILED` | Audit hash chain broken. |
| `LOCK_TIMEOUT` | Could not obtain the exclusive lock; nothing changed. |
| `WRITE_FAILED` | Write interrupted; state `APPLYING`, retry reconciles. |
| `READBACK_MISMATCH` | Cells differ from approved values after writing. |
| `RECONCILIATION_REQUIRED` | State is neither baseline nor proposed. |
| `FORBIDDEN` | Reserved. |
| `INTERNAL_ERROR` | Unexpected failure; no detail is returned. **The outcome is unknown**: read the status before retrying. |
