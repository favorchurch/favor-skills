# Favor Skills

Skill definitions for Favor Church AI agents. Each folder holds one `SKILL.md`. Keep skills accurate and small; one source of truth per fact.

<!-- favor-review-policy:start -->
## Mandatory Favor PR review

Every ending pull request **MUST** have one completed independent review of its current head before it merges. An *ending* PR is one whose base is the default branch or any other long-lived branch (such as `preview`, a release or a deployment branch). A *stacked* PR is one whose base is another open PR's head branch or an Auto Office run's integration branch; its work reaches a long-lived branch only through a reviewed ending PR, so it needs no review of its own.

- If the ending PR already carries a posted `REVIEW: APPROVED head <sha>` comment for its current head, that is its review: **do not** post `/review` as well. The comment must say who reviewed: Auto Office's names its run and review gate; a separate independent reviewer agent's names its harness, model and the brief it reviewed against, and has a `base <sha>` line equal to the PR's current base. A comment with neither, or one written by the PR's own author or its subagent, does not count. Auto Office's needs no base line: `office land` posts it from its lane or convergence review, merges pinned to that head, and refuses unless the merged result equals the tree its review approved. If the base moved after a reviewer agent's comment, or a `REVIEW: CHANGES REQUESTED` comment is newer, get a new review.
- Otherwise get it from Favor Review, the canonical PR review service, by posting the PR comment `/review` (default reviewer). Use `gh pr comment <n> --body "/review"`.
- **MUST NOT** count self-review, the PR author's own subagent, a direct model call or `@claude review` as the review.
- **MUST** honor an explicit reviewer choice with the documented syntax: `/review codex`, `/review sonnet`, `/review opus`, `/review sonnet sub`, `/review opus sub` (default is `/review` or `/review shared`). Never switch reviewer silently.
- **MUST** confirm the review is for the PR's current HEAD and base, and resolve blocking findings before merging. After any push the earlier review no longer counts: get a new one the same way.
- **MUST** fail visibly: if the review fails, is unavailable, or the reviewer's subscription is exhausted, say so on the PR and stop. Do not merge on an acknowledgement alone. Only if the service is genuinely unavailable for this repository and repository policy permits another independent review may you use one, recorded on the PR as a **bootstrap exception** (never called a Favor Review).
- Reviews never authorize a merge by themselves; branch protection, required checks and deployment rules still apply.

Full instructions: the `favor-review` skill in https://github.com/favorchurch/favor-skills and https://github.com/favorchurch/favor-review/blob/main/docs/USAGE.md.
<!-- favor-review-policy:end -->
