## Mandatory Favor PR review

Every pull request that lands on the default branch (an *ending* PR) **MUST** have one completed independent review of its current head before it merges. A stacked or intermediate PR (its base is not the default branch, such as an Office task PR feeding an integration branch) needs no review of its own: its work is reviewed on the ending PR.

- If the ending PR already carries a posted `REVIEW: APPROVED head <sha>` comment for its current head, from Auto Office's review (`office land` posts it from its lane or convergence review) or from a separate independent reviewer agent, that is its review. **Do not** post `/review` as well.
- Otherwise get it from Favor Review, the canonical PR review service, by posting the PR comment `/review` (default reviewer). Use `gh pr comment <n> --body "/review"`.
- **MUST NOT** count self-review, the PR author's own subagent, a direct model call or `@claude review` as the review.
- **MUST** honor an explicit reviewer choice with the documented syntax: `/review codex`, `/review sonnet`, `/review opus`, `/review sonnet sub`, `/review opus sub` (default is `/review` or `/review shared`). Never switch reviewer silently.
- **MUST** confirm the review is for the PR's current HEAD (and, for Favor Review, its current base), and resolve blocking findings before merging. After any push the earlier review no longer counts: get a new one the same way.
- **MUST** fail visibly: if the review fails, is unavailable, or the reviewer's subscription is exhausted, say so on the PR and stop. Do not merge on an acknowledgement alone. Only if the service is genuinely unavailable for this repository and repository policy permits another independent review may you use one, recorded on the PR as a **bootstrap exception** (never called a Favor Review).
- Reviews never authorize a merge by themselves; branch protection, required checks and deployment rules still apply.

Full instructions: the `favor-review` skill in https://github.com/favorchurch/favor-skills and https://github.com/favorchurch/favor-review/blob/main/docs/USAGE.md.
