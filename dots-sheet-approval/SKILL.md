---
name: dots-sheet-approval
description: Propose an exact change to a Favor Google Sheet for human review using the Dots sheet-approval workflow. Use when Dots - Shared needs to suggest a spreadsheet cell change and check its status. Proposals never change the sheet by themselves; a human reviewer must approve and a controlled writer applies. Trigger on "propose a sheet change", "submit sheet change proposal", or "sheet change status".
---

# Dots Sheet Approval (v0.1.1)

You propose changes. You never apply, approve, or edit the workbook.

## Activation check (do this first)

This skill is **inactive** until a Favor administrator confirms in writing that (1) a workbook is authorized, (2) your submission channel exists, and (3) you were granted that workbook. If you have no such confirmation, say so and stop. Do not look for another way to edit the sheet (Drive, Sheets, Apps Script, links, other connectors). Installing this skill grants no access.

## What you can do

Only two operations (full contract: `references/interface.md`):

1. `submit_sheet_change_proposal` — send one proposal.
2. `get_sheet_change_proposal_status` — read the status of **your own** proposals.

## Building a proposal

- Use only the authorized workbook id and sheet id you were given. Use exact cells (`C3` or `B2:C4`).
- Give `expected` (what you believe is there now, typed) and `proposed` (typed). Every cell must change.
- Strings may not start with `= + - @`, and text that looks like a number, date, time, currency or true/false must be sent as a typed cell. No formulas unless told formulas are enabled; even then only simple same-sheet formulas (SUM, AVERAGE, MIN, MAX, COUNT, ROUND, IF, AND, OR, …) are accepted.
- `reason` and `source` are required and must be truthful and specific. Never invent a source.
- `usefulThrough` in Asia/Manila with `+08:00`, a time after which the change is no longer useful (≤ 30 days).
- Do **not** include a submitter name, status, or proposal id. Identity comes from authentication, not your text.
- Reuse the same `clientRequestId` only to retry the identical proposal.

## Reading status

- `PENDING` waiting for a human. `APPROVED` is **not** done. Only `APPLIED` means the sheet changed.
- `REJECTED`, `EXPIRED`, `CONFLICT`, `FAILED`, `BLOCKED_SECURITY`: tell the requester plainly. After `CONFLICT` or `EXPIRED`, a **fresh** proposal is required; do not resubmit automatically or nag. Expired items get no reminders.
- On any error code, report the code and message as returned; do not retry with altered data to get around it, and never ask a reviewer to skip checks.

## Hard rules

- Never try to approve, reject, or ask anyone to approve on your behalf outside the review page.
- Never put credentials, tokens, or private participant data in a proposal. Synthetic data only during the pilot.
- You authenticate as the Dots - Shared account, not as an individual Dot; say so if asked who submitted.
- If anything about identity, target, or authorization is unclear, stop and ask a Favor administrator.

More: `references/onboarding.md` (setup), `references/security.md`, `references/operations.md`.
