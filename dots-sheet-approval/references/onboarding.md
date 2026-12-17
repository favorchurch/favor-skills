# Onboarding Dots - Shared (admin-facing)

**Current state: nothing is activated.** No workbook, deployment, registry entry, or submitter channel exists. Do not tell Dots it can submit until every step below is done by Favor humans.

## What Dots can and cannot be

- Dots - Shared is one ChatGPT Business identity. It cannot prove which individual Dot acted. Treat every submission as "from the Dots - Shared account", relayed or credentialed.
- Dots gets **no** GitHub access, **no** workbook access, **no** approval authority.

## Activation sequence (each step is a separate authorization)

1. **Install the skill** (`dots-sheet-approval/SKILL.md`) into Dots' instructions. This grants nothing.
2. **Founder authorizes the sandbox** (Stage A in `operations.md`): named owner, named reviewer, one synthetic workbook.
3. **Administrator authenticates identities**: adds the reviewer(s) and the Dots operator to `REGISTRY_JSON`; operator must not be a reviewer for the same workbook.
4. **Administrator authorizes the operation**: grants `dots-shared` the synthetic workbook and the allowed ranges in `CONFIG_JSON`.
5. **Activate the connection** (Stage B): human installs and deploys the review app; verify with separate identities.
6. **Only then** may the operator relay a first synthetic proposal. Keep `applyEnabled:false` until the critical tests in `docs/handoff.md` pass on real Google.

## Pilot submission channel

Operator relay: an authorized Favor human, signed in with a domain account, submits the JSON Dots drafted. That human is recorded as the relay and can never decide that proposal. A bearer-credential channel needs separate authorization (ADR-001, D4).

## First-time walkthrough (synthetic)

1. Dots drafts a proposal JSON (see `interface.md`) using only synthetic data and states the reason and source.
2. Operator submits it; status is `PENDING`; **no cell changes**.
3. Reviewer opens the review page, compares baseline / now / proposed, approves or rejects.
4. With apply disabled: status `APPROVED`, `applied:false`. With apply enabled and exclusivity verified: `APPLIED` after read-back.
5. Dots (via the operator) reads status. `APPROVED` is not "done"; only `APPLIED` is.

A full offline walkthrough: `npm run dry-run` (mock ports, not Google).

## Adding future submitters (Rockbot, Claude Duet, …)

Each needs its own registry principal, credential or operator mapping, workbook grant and administrator sign-off. None has access in this pilot.
