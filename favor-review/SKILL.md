---
name: favor-review
description: Mandatory Favor PR review. Use whenever a pull request in a favorchurch repository needs review, is about to be merged, or the user mentions /review, a reviewer, or Favor Review. Defines the PR comment command, how to pick or switch reviewer, how to verify the review is for the current HEAD, and what to do when it fails.
---

# Favor Review

`favor-review` is the canonical pull request review mechanism for the `favorchurch` organization. A collaborator with write access posts a PR comment; a service runs one named reviewer against the exact head commit and publishes a GitHub review.

**Source of truth.** Commands, reviewer capabilities, lifecycle, failures and onboarding live in `docs/USAGE.md` in https://github.com/favorchurch/favor-review (the code is `favor_review/registry.py`). This skill does not redefine them; it tells you what you must do. If this page and `docs/USAGE.md` differ, `docs/USAGE.md` wins: read it when in doubt.

## The rule (mandatory)

1. Wherever Favor Review is available, every PR **MUST** get a completed review started by posting the `/review` command as a PR comment. Do it with `gh pr comment <n> --body "/review"`.
2. You **MUST NOT** substitute self-review, a locally dispatched reviewer, an independent subagent, a direct model call, `@claude review`, or any other mechanism. These may supplement the canonical review and never replace it.
3. You **MUST** verify the review is for the PR's current HEAD (and current base) and resolve blocking findings before merging.
4. You **MUST** honor an explicit reviewer choice and use the syntax below. Never silently change reviewer, model or account.
5. You **MUST** fail visibly: if dispatch, authentication, subscription capacity or execution fails, or nothing happens, say so on the PR and stop. No completed review means the PR is blocked on review, not merged.
6. A good review never authorizes a merge by itself. Branch protection, required checks, approvals and deployment rules still apply. Never bypass them.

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

1. Push your changes. Open the PR.
2. Post the command. Wait for `favor-review[bot]` to acknowledge it (usually within two minutes; reviews can take several minutes and may queue). An acknowledgement is not a review.
3. Wait for the published review. Verify it: its `commit_id` and "Reviewed head" equal the current head SHA, its "Base" equals the current base SHA, and its state is not `DISMISSED`. Commands are in `docs/USAGE.md`, "Checking the review is for the current head". Read the body and the inline comments.
4. Resolve every blocking finding (anything behind `CHANGES_REQUESTED` or `BLOCKED`), or record on the PR why it does not apply. Push, then post the same command again for the new head. Any push invalidates the earlier review.
5. Merge only on a completed review of the current head with no unresolved blocking finding, after the repository's own checks and approvals.

PRs authored by a configured comment-only author (currently `mbtiongson1`) receive comment reviews instead of requested changes. Read the verdict in the review body and act on that verdict: `CHANGES_REQUESTED` or `BLOCKED` blocks the merge even though GitHub shows a comment; `APPROVE` and `APPROVE_WITH_NITS` do not.

## Failure and unavailability

- A failure notice (`quota_exhausted`, `auth_expired`, `timeout`, and so on) means no review exists. Report it with the request id and stop; `docs/USAGE.md` says what each means and who acts. Escalate host problems on favorchurch/rock-steward#321.
- No reply at all: wait five minutes, check you posted an exact command with write access, then escalate. Do not treat silence as success.
- A repository where the service is genuinely unavailable (not enabled, or the service is down) is handled per that repository, not per organization. Say so on the PR and stop, unless that repository's own policy permits another independent review. Then, and only then, the other review is a **bootstrap exception**: record it on the PR, name the mechanism, and never call it a Favor Review. Never bypass branch protection or required checks.
- Do not enable repositories, change reviewer routes or change the service's security configuration unless the owner explicitly asks.

## Onboarding a new repository

New repositories inherit this policy: the owner enables the repository on the service (`docs/USAGE.md`, "Onboarding a repository"), and the repository's `CLAUDE.md` and `AGENTS.md` carry the policy block from `policy-block.md` in this skill's directory (`favor-review/policy-block.md` in favor-skills).
