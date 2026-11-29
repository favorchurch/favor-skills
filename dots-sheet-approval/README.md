# dots-sheet-approval

A pull-request-style approval workflow for Google Sheets. An authorized AI agent **proposes** an exact cell change; an independently authenticated human **reviews**; a controlled writer **applies only the exact approved change** after integrity, authorization, baseline, expiry and exclusivity checks, verifies it, and writes an audit receipt.

Status: **v0.1.0, engineering preview.** Offline engine and tests are complete. **No Google resource exists, nothing has been deployed, and no real Dots - Shared identity is connected.** The Apps Script adapter has only been parse-checked.

| Path | Purpose |
|---|---|
| `SKILL.md` | Instructions for Dots - Shared (inactive until activated) |
| `references/` | `interface`, `onboarding`, `security`, `operations` |
| `docs/adr-001-architecture.md` | Architecture decision and founder decisions |
| `docs/handoff.md` | Handoff packet and testing evidence |
| `src/engine.js` | Core logic, no Google APIs, injected ports |
| `src/entrypoints.js` | The only client-callable surface |
| `apps-script/review-app/` | Reference Apps Script adapter + review page (**unexecuted**) |
| `fixtures/` | Synthetic data and examples |
| `test/` | `node:test` suites (mock ports) |
| `scripts/` | `dry-run.js`, `scan-secrets.sh` |

```bash
cd dots-sheet-approval
npm test        # 59 offline tests, no network, no Google
npm run dry-run # synthetic walkthrough with mock ports
npm run scan    # secret scan (gitleaks if installed, else pattern scan)
```

Read `docs/adr-001-architecture.md` first: it explains why the bound-script design was rejected and what the founder must decide before any Google resource is created.
