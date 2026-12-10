---
name: favor-review
description: Mandatory Favor PR review, one per ending PR (base is a long-lived branch). Use whenever a pull request in a favorchurch repository needs review, is about to be merged, or the user mentions /review, a reviewer, or Favor Review. Defines the PR comment command, how to pick or switch reviewer, how to verify the review is for the current HEAD, and what to do when it fails.
---

# Favor Review

`favor-review` is the canonical pull request review mechanism for the `favorchurch` organization. A collaborator with write access posts a PR comment; a service runs one named reviewer against the exact head commit and publishes a GitHub review.

**Source of truth.** Commands, reviewer capabilities, lifecycle, failures and onboarding live in `docs/USAGE.md` in https://github.com/favorchurch/favor-review (the code is `favor_review/registry.py`). This skill does not redefine them; it tells you what you must do. If this page and `docs/USAGE.md` differ, `docs/USAGE.md` wins: read it when in doubt.

## The rule (mandatory)

1. Every ending PR **MUST** have one completed independent review of its current head before it merges. An *ending* PR is one whose base is the default branch or any other long-lived branch (such as `preview`, a release or a deployment branch). A *stacked* PR is one whose base is another open PR's head branch or an Auto Office run's integration branch, and is not itself a long-lived branch; its work reaches a long-lived branch only through that reviewed ending PR, so it needs no review of its own. A long-lived base always makes a PR ending, and any PR not positively shown to be stacked counts as ending. If the PR it is stacked on merges or closes first, do not merge it into the leftover branch: retarget it to a long-lived branch, where it is an ending PR.
2. If the ending PR already carries a posted `REVIEW: APPROVED head <sha>` comment for its current head, that is its review: do not post `/review` as well (it would review the same head twice), unless the user named a reviewer (then post that reviewer's command). It counts only when all of this holds. It was posted by an account with write access to the repository (the same bar as `/review`). It says who reviewed, and that review can be looked up: Auto Office's names its run and review gate (`office status`, `office inspect`); a separate independent reviewer agent's names its harness, model, the brief it reviewed against and a review record that can be opened (an output file, log or session id), has a `base <sha>` line equal to the PR's current base, and that record shows the same verdict, head and base. It was not written by the PR's own author or its subagent. Auto Office's approval needs no base line, but it covers only a merge done by `office land`, which posts it from its lane or convergence review, merges pinned to that head, and refuses unless the merged result equals the tree its review approved; any other merge needs its own review. If the base moved after a reviewer agent's comment, get a new review. It is void until resolved while a later blocking verdict stands (a `REVIEW: CHANGES REQUESTED` comment, or a `CHANGES_REQUESTED` or `BLOCKED` GitHub review) or any finding in a review, inline comment or PR comment is unresolved, whenever it was posted. If the user named a reviewer, get that reviewer's review even when an approval exists. Checking either kind: `docs/USAGE.md`, "Checking the review is for the current head".
3. Otherwise, wherever Favor Review is available, start the review by posting the `/review` command as a PR comment: `gh pr comment <n> --body "/review"`.
4. You **MUST NOT** count self-review, the PR author's own subagent, a direct model call or `@claude review` as the review.
5. You **MUST** verify the review is for the PR's current HEAD (and, for Favor Review, its current base) and resolve blocking findings before merging.
6. You **MUST** honor an explicit reviewer choice and use the syntax below. Never silently change reviewer, model or account.
7. You **MUST** fail visibly: if dispatch, authentication, subscription capacity or execution fails, or nothing happens, say so on the PR and stop. No completed review means the PR is blocked on review, not merged.
8. A good review never authorizes a merge by itself. Branch protection, required checks, approvals and deployment rules still apply. Never bypass them.

## Choosing and switching reviewer

Post the command alone as the first line of a new top-level comment. The service reads exactly these strings and nothing else:

| Command | Reviewer |
|---|---|
| `/review` or `/review shared` | Shared reviewer. **Default**: use it unless the user named another. |
| `/review codex` | Codex |
| `/review claude` or `/review sonnet` | Claude Sonnet (API) |
| `/review opus` | Claude Opus (API) |
| `/review sonnet sub` | Claude Sonnet (subscription) |
| `/review opus sub` | Claude Opus (subscription) |
| `/review neon` or `/review agy` | Antigravity; may be disabled |

To switch, post a new comment with a different command. Each command runs one route; there is no fallback, and no other arguments or aliases exist. If the user says "use Opus", post `/review opus`. If the named route is disabled or exhausted, ask the user or owner which to use; do not choose for them.

## Procedure

1. Push your changes. Open the PR. If it is stacked (rule 1) and the user did not ask for a review, stop here: it needs no review of its own. If the user asked for one, get it from the reviewer they named (rule 6): go to step 2. If the user named no other reviewer and the ending PR already has a completed review of its current head, either a posted `REVIEW: APPROVED head <sha>` comment whose author, record, head and base qualify under rule 2, or a completed Favor Review whose head and base equal the current ones (check as in step 3), do not post a command. Instead read every review on the PR (any author; body and inline comments) and every PR comment (the commands in `docs/USAGE.md`, "Checking the review is for the current head"). If a `CHANGES_REQUESTED` or `BLOCKED` verdict newer than that review stands, or any finding is unresolved whenever it was posted, go to step 4; otherwise go to step 5. In every other case, go to step 2.
2. Post the command. Wait for `favor-review[bot]` to acknowledge it (usually within two minutes; reviews can take several minutes and may queue). An acknowledgement is not a review.
3. Wait for the published review. Verify it: its `commit_id` and "Reviewed head" equal the current head SHA, its "Base" equals the current base SHA, and its state is not `DISMISSED`. Commands are in `docs/USAGE.md`, "Checking the review is for the current head". Read the body and the inline comments.
4. Resolve every blocking finding (anything behind `CHANGES_REQUESTED` or `BLOCKED`, and any unresolved finding in a review or PR comment), or record on the PR why it does not apply. If you changed anything, push, then post the same command again for the new head: any push invalidates the earlier review. If nothing changed, go to step 5.
5. Merge only on a completed review of the current head with no unresolved blocking finding, after the repository's own checks and approvals.

PRs authored by a configured comment-only author (currently `mbtiongson1`) receive comment reviews instead of requested changes. Read the verdict in the review body and act on that verdict: `CHANGES_REQUESTED` or `BLOCKED` blocks the merge even though GitHub shows a comment; `APPROVE` and `APPROVE_WITH_NITS` do not.

## Failure and unavailability

- A failure notice (`quota_exhausted`, `auth_expired`, `timeout`, and so on) means no review exists. Report it with the request id and stop; `docs/USAGE.md` says what each means and who acts. Escalate host problems on favorchurch/rock-steward#321.
- No reply at all: wait five minutes, check you posted an exact command with write access, then escalate. Do not treat silence as success.
- A repository where the service is genuinely unavailable (not enabled, or the service is down) is handled per that repository, not per organization. Say so on the PR and stop, unless that repository's own policy permits another independent review. Then, and only then, the other review is a **bootstrap exception**: record it on the PR, name the mechanism, and never call it a Favor Review. Never bypass branch protection or required checks.
- Do not enable repositories, change reviewer routes or change the service's security configuration unless the owner explicitly asks.

## Onboarding a new repository

New repositories inherit this policy: the owner enables the repository on the service (`docs/USAGE.md`, "Onboarding a repository"), and the repository's `CLAUDE.md` and `AGENTS.md` carry the policy block from `policy-block.md` in this skill's directory (`favor-review/policy-block.md` in favor-skills).
