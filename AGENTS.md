# Favor Skills

Skill definitions for Favor Church AI agents. Each folder holds one `SKILL.md`. Keep skills accurate and small; one source of truth per fact.

<!-- favor-review-policy:start -->
## Mandatory Favor PR review

Every ending pull request **MUST** have one completed independent review of its current head before it merges. An *ending* PR is one whose base is the default branch or any other long-lived branch (such as `preview`, a release or a deployment branch). A *stacked* PR is one whose base is another open PR's head branch or an Auto Office run's integration branch; its work reaches a long-lived branch only through a reviewed ending PR, so it needs no review of its own. Any PR not positively shown to be stacked counts as ending.

- If the ending PR already carries a posted `REVIEW: APPROVED head <sha>` comment for its current head, that is its review: **do not** post `/review` as well, unless the user named a reviewer (then post that reviewer's command). It counts only when all of this holds. It was posted by an account with write access to the repository (the same bar as `/review`). It says who reviewed, and that review can be looked up: Auto Office's names its run and review gate (`office status`, `office inspect`); a separate independent reviewer agent's names its harness, model, the brief it reviewed against and a review record that can be opened (an output file, log or session id), has a `base <sha>` line equal to the PR's current base, and that record shows the same verdict, head and base. It was not written by the PR's own author or its subagent. Auto Office's approval needs no base line, but it covers only a merge done by `office land`, which posts it from its lane or convergence review, merges pinned to that head, and refuses unless the merged result equals the tree its review approved; any other merge needs its own review. If the base moved after a reviewer agent's comment, get a new review. It is void until resolved while a later blocking verdict stands (a `REVIEW: CHANGES REQUESTED` comment, or a `CHANGES_REQUESTED` or `BLOCKED` GitHub review) or any finding in a review, inline comment or PR comment is unresolved, whenever it was posted. If the user named a reviewer, get that reviewer's review even when an approval exists.
- Otherwise get it from Favor Review, the canonical PR review service, by posting the PR comment `/review` (default reviewer). Use `gh pr comment <n> --body "/review"`.
- **MUST NOT** count self-review, the PR author's own subagent, a direct model call or `@claude review` as the review.
- **MUST** honor an explicit reviewer choice with the documented syntax: `/review codex`, `/review sonnet`, `/review opus`, `/review sonnet sub`, `/review opus sub` (default is `/review` or `/review shared`). Never switch reviewer silently.
- **MUST** confirm the review is for the PR's current HEAD and, except for an Auto Office approval (see above), its current base, and resolve blocking findings before merging. After any push the earlier review no longer counts: get a new one the same way.
- **MUST** fail visibly: if the review fails, is unavailable, or the reviewer's subscription is exhausted, say so on the PR and stop. Do not merge on an acknowledgement alone. Only if the service is genuinely unavailable for this repository and repository policy permits another independent review may you use one, recorded on the PR as a **bootstrap exception** (never called a Favor Review).
- Reviews never authorize a merge by themselves; branch protection, required checks and deployment rules still apply.

Full instructions: the `favor-review` skill in https://github.com/favorchurch/favor-skills and https://github.com/favorchurch/favor-review/blob/main/docs/USAGE.md.
<!-- favor-review-policy:end -->
