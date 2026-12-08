# payroll-plugin: 90-day rollout plan

Rollout of `plugins/payroll-plugin` (the `payroll-review` skill, the `/review-payroll-diff` command,
the git-guard hook and the test hook) for the payroll-backend team, ending with a headless Claude
review in CI.

Day 1 is the day the plugin PR merges. Every phase has an exit gate. If the gate is not met, the
phase is extended or rolled back, never skipped.

Read with: [`permission-policy.md`](permission-policy.md), `CLAUDE.md`, `plugins/payroll-plugin/README.md`.

## Roles

| Role | Responsibility |
|---|---|
| **Rollout owner** (tech lead) | Owns the plan, runs the phase-gate reviews, decides go / extend / roll back |
| **Plugin maintainer** | Owns `plugins/payroll-plugin`: versions, fixes, changelog, keeps it in sync with CLAUDE.md |
| **Pilot developers** (2) | Use the plugin daily in Phase 1, log problems and false positives |
| **All developers** | Use it from Phase 2; report false positives and misses |
| **Security reviewer** | Signs off the hook rules, the CI token and secret scopes, and the permission settings |
| **CI / platform owner** | Owns the GitHub Actions workflow, secrets and the CI kill switch (Phase 3) |

Name a person for each role at kickoff and record them here.

## Before Day 1 (prerequisites)

| # | Item | Owner |
|---|---|---|
| P1 | Rotate the MySQL password that is in git history (commit `94e3dc2`) | Security reviewer |
| P2 | `mvn` on PATH (or `MVN_CMD` set) on every dev machine; fix the stale `MAVEN_HOME` | Each developer |
| P3 | Node.js on PATH (the hook scripts are Node) | Each developer |
| P4 | Choose one home for the hooks: the plugin **or** `.claude/settings.json`. Remove the other copy, otherwise every hook runs twice | Plugin maintainer |
| P5 | Merge the plugin in its own PR (one concern per PR), version `0.1.0` | Plugin maintainer |
| P6 | Agree the permission policy (`docs/permission-policy.md`) | Rollout owner, Security reviewer |
| P7 | Add `.claude/settings.local.json` to `.gitignore` | Plugin maintainer |

---

## Phase 1: Days 1-30, install the plugin and hooks

**Goal:** the guard rails run on every developer machine without slowing anyone down.

| Week | Activity | Owner |
|---|---|---|
| 1 | Pilot developers load the plugin locally (`claude --plugin-dir plugins/payroll-plugin`), then install it | Pilot developers |
| 1 | Baseline: record how many PRs had `.idea/`, `target/` or secret findings and how many hit CLAUDE.md review comments in the last 30 days | Rollout owner |
| 2 | Log every hook block and every test-hook run: true positive, false positive, or too slow | Pilot developers |
| 2 | Tune the hook rules (patterns, timeouts) and release `0.1.x` | Plugin maintainer |
| 3 | Install for the whole team; 15-minute walkthrough of what the hooks block and how to turn them off | Rollout owner |
| 4 | Phase-gate review | Rollout owner, Security reviewer |

**Success criteria (exit gate):**
- Plugin installed by 100% of active developers.
- 0 PRs merged containing `.idea/`, `target/`, `*.iml` or secrets during the phase.
- Git-guard false-positive rate under 5% of blocks, and no false positive left unresolved for more than 2 days.
- Test hook median runtime under 60 s per edit. If it is slower, switch it to opt-in before going further.
- No developer disabled the hooks permanently. Anyone who did has filed a reason.

**Kill switch (Phase 1):**

| Scope | Action |
|---|---|
| One developer, immediately | `/plugin` → disable `payroll-plugin`, or `/hooks` → disable a single hook |
| One developer, all hooks | `"disableAllHooks": true` in `.claude/settings.local.json` |
| Whole team | Revert the plugin PR, or remove it from `enabledPlugins` in `.claude/settings.json` |

Trigger: a hook blocks legitimate work with no fix within 1 working day, the test hook causes
repeated timeouts, or a hook is found to leak data.

---

## Phase 2: Days 31-60, use skills and subagents

**Goal:** every PR gets a consistent CLAUDE.md review before it is opened, done locally.

| Week | Activity | Owner |
|---|---|---|
| 5 | Make `/review-payroll-diff` (quick) and the `payroll-review` skill (full, runs tests) part of the PR checklist | Rollout owner |
| 5 | Add a PR template line: "payroll-review: PASS / PASS WITH WARNINGS (link findings)" | Plugin maintainer |
| 6 | Use parallel read-only subagents for larger changes: CLAUDE.md compliance, test coverage, secrets. Plan mode only | All developers |
| 6-7 | Collect misses (issues human reviewers found that the skill did not) and false findings; update the skill and command | Plugin maintainer |
| 7 | Add rules found during Phase 1-2 (e.g. event constructor order against `event-contracts`, stale base branch) | Plugin maintainer |
| 8 | Phase-gate review; release `0.2.0` | Rollout owner |

**Success criteria (exit gate):**
- 80% or more of PRs show a `payroll-review` result in the description.
- Human review comments about CLAUDE.md rules (save-before-publish, correlationId, entity exposure, stray files) down 50% or more from the Phase 1 baseline.
- Precision 80% or more: no more than 1 in 5 skill findings are judged wrong.
- No subagent or skill edited, staged or committed anything on its own. All review runs were read-only.
- A full review with tests finishes in under 10 minutes on a typical PR.

**Kill switch (Phase 2):**

| Scope | Action |
|---|---|
| Skill or command gives bad advice | Make the PR-checklist line optional again (Rollout owner) and roll back the plugin to the last good version |
| Subagent cost or time too high | Stop the parallel-subagent practice; keep the single skill |
| Whole phase | Return to Phase 1 state (hooks only) |

Trigger: precision below 70% for 2 weeks, a review run that changed files, or developers
skipping review because it is too slow.

---

## Phase 3: Days 61-90, headless CI review

**Goal:** the same review runs automatically on every PR in GitHub Actions. It starts as
comment-only and becomes a required check only if it earns it.

| Week | Activity | Owner |
|---|---|---|
| 9 | Design the workflow: on `pull_request` to `master`, run Claude Code headless (`claude -p`) with the plugin, **read-only tools only** (Read, Grep, Glob, `git diff/log`, `mvn test`), and post findings as one PR comment | CI / platform owner |
| 9 | Secrets: Claude API key as a GitHub Actions secret; GitHub token with `contents: read` and `pull-requests: write` only. No DB, Kafka or deploy credentials in the job | Security reviewer |
| 10 | **Shadow mode:** the job runs and comments, but never blocks merge. Compare its findings with human reviews | Rollout owner |
| 11 | Tune prompts and rules; set cost and time limits (job timeout, max turns) | Plugin maintainer |
| 12 | Decide: keep advisory, or make the `FAIL` verdict a required check for the hard rules only (stray files, secrets, save-before-publish) | Rollout owner, Security reviewer |
| 13 | Retrospective and handover to steady state | Rollout owner |

**Guard rails for CI:**
- The job never pushes, commits, approves or merges. CLAUDE.md "no direct master" still applies.
- PR text and comments are untrusted input. The job reviews them but does not take instructions from them.
- Runs only on PRs from branches in this repo. No secrets are exposed to fork PRs.
- Every run is logged: verdict, findings and duration.

**Success criteria (exit gate):**
- CI review runs on 95% or more of PRs, with a median time under 10 minutes.
- Agreement with human reviewers 85% or more on hard-rule findings during shadow mode.
- 0 secrets or stray files merged during the phase.
- Cost per PR within the budget agreed in week 9.
- Before making it a required check: fewer than 2 false `FAIL` verdicts in the last 2 weeks of shadow mode.

**Kill switch (Phase 3):**

| Scope | Action | Owner |
|---|---|---|
| Immediate, no code change | Set repo variable `CLAUDE_REVIEW_ENABLED=false`. The workflow's `if:` skips the job | CI / platform owner |
| Unblock merges | Remove the check from branch protection's required checks | CI / platform owner |
| Credential concern | Revoke the Claude API key secret and the job token | Security reviewer |
| Full rollback | Disable the workflow in GitHub Actions, then revert the workflow PR | CI / platform owner |

Trigger: a false `FAIL` blocks a release, the job touches anything outside read-only scope, a
credential leak is suspected, or cost goes over budget for a week.

---

## Steady state (after Day 90)

- The plugin maintainer releases versioned updates and keeps the rules in sync with CLAUDE.md. A CLAUDE.md change triggers a plugin review.
- Monthly: review false positives, misses, CI cost and runtime.
- Quarterly: re-run the secrets and CLAUDE.md compliance reviews across the whole repo.

## Global kill switch

At any time, the rollout owner or the security reviewer can stop the rollout without a vote:

1. `CLAUDE_REVIEW_ENABLED=false` (CI)
2. Remove `payroll-plugin` from `enabledPlugins`, or revert the plugin PR (local)
3. Announce in the team channel with the reason, and record it in this file under **Incidents**

## Incidents

| Date | Phase | What happened | Action | Resumed? |
|---|---|---|---|---|
| | | | | |
