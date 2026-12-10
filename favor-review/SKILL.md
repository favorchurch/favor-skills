---
name: favor-review
description: Optional, recommended Favor PR review. Use when a pull request in a favorchurch repository could benefit from an independent review, or the user mentions /review, a reviewer, or Favor Review. Explains the PR comment command, how to pick a reviewer, how to check a review is for the current HEAD, and how to handle failures. Favor Review is not a merge gate.
---

# Favor Review

`favor-review` is an optional, recommended pull request review service for the `favorchurch` organization. A collaborator with write access posts a PR comment; the service runs one named reviewer against the exact head commit and publishes a GitHub review.

**Source of truth.** Commands, reviewer capabilities, lifecycle, failures and onboarding live in `docs/USAGE.md` in https://github.com/favorchurch/favor-review (the code is `favor_review/registry.py`). This skill summarizes how to use the service. If this page and `docs/USAGE.md` differ, `docs/USAGE.md` wins: read it when in doubt.

## Policy

1. Favor Review is **optional and recommended**. Use it when it is beneficial, for example for larger or riskier changes, or when the user asks for it.
2. It is **not a merge gate**. Requesting a review, receiving a completed review and obtaining an approval verdict are not prerequisites for merging.
3. Review verdicts are **advisory**. Evaluate each finding with your own engineering judgment: address genuine issues, and record on the PR why you decline any others.
4. Other review mechanisms (personal, local, subagent or direct-model reviews) are equally valid. Choose the level of review that fits the complexity, risk and instructions of the task.
5. If the user explicitly requests a particular review workflow for a task, honor it for that task. Do not generalize it into a requirement for other work.
6. Service failures, exhausted subscriptions, unavailable reviewers and pending reviews do not by themselves block a merge.
7. Repository safeguards (branch protection, required checks, approvals, deployment rules) and merge authorization still apply. Never bypass them.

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

## Procedure (when you use it)

1. Push your changes and open the PR.
2. Post the command. An acknowledgement from `favor-review[bot]` is not a review; reviews can take several minutes and may queue.
3. When the review is published, check it is for the current head: its `commit_id` and "Reviewed head" equal the current head SHA, its "Base" equals the current base SHA, and its state is not `DISMISSED`. Commands are in `docs/USAGE.md`, "Checking the review is for the current head".
4. Read the verdict and the findings. Address the ones you judge genuine, and record on the PR why you decline the rest. Any push after the review means it no longer covers the new head; request another only if you want that coverage.
5. Merge under the repository's normal rules. A review never authorizes a merge by itself.

PRs authored by a configured comment-only author (currently `mbtiongson1`) receive comment reviews instead of requested changes. The verdict still appears in the review body, and it is advisory like any other verdict.

## Failure and unavailability

- A failure notice (`quota_exhausted`, `auth_expired`, `timeout`, and so on) means no review exists. Say so on the PR with the request id. It does not block the merge: continue on your own judgment, or ask the requester whether to try another command. `docs/USAGE.md` says what each reason means and who acts. Host problems go to favorchurch/rock-steward#321.
- No reply at all: wait five minutes, check that you posted an exact command with write access, then escalate if you still want the review. Do not treat silence as a completed review.
- A repository where the service is genuinely unavailable is handled per repository, not per organization. Say so on the PR if relevant and carry on.
- Do not enable repositories, change reviewer routes or change the service's security configuration unless the owner explicitly asks.

## Onboarding

The owner enables a repository on the service (see `docs/USAGE.md`, "New and renamed repositories"). Repositories may carry the policy block from `policy-block.md` in this skill's directory in their `CLAUDE.md` and `AGENTS.md` so contributors and agents know the service exists. Those files do not enable the service.
