---
description: Quick review of the payroll-backend diff against the CLAUDE.md rules (no test run)
argument-hint: "[base-ref, default origin/master]"
allowed-tools: Bash(git diff:*), Bash(git status:*), Bash(git log:*), Bash(git fetch:*), Bash(git rev-parse:*), Read, Grep, Glob
---

Review the current change in this repo against `CLAUDE.md`. Report only: do not edit, stage, commit or push anything.

Base ref: `$ARGUMENTS` if given, otherwise `origin/master`. Run `git fetch --quiet` first so the base is current, then collect:
- `git diff --name-status <base>...HEAD` and `git diff <base>...HEAD` (committed on this branch)
- `git diff HEAD` (uncommitted)
- `git status --porcelain --untracked-files=all`

If the local `master` is behind `origin/master`, say so: the branch may be based on a stale base.

Read `CLAUDE.md`, then check the changed code (read enough of each changed file to judge, not only the hunks):

1. **Save before publish.** `reportPayroll` is `validate -> repository.save -> sendPayroll(toEvent(saved)) -> sendLog`. Events are built from the saved entity, never the request. Nothing is published when validation fails. `saveCompleted` updates the DB before logging.
2. **correlationId.** Generated once in `PayrollService`. It must flow unchanged into the DB record, Kafka key, Camunda business key and variable, every `LogEvent` and every log line. Flag any regeneration, drop or rename.
3. **No entity in controllers.** `PayrollRecord` must not appear in a controller's parameters or responses.
4. **Contracts.** Event constructors match `event-contracts` (for example `LogEvent(correlationId, employeeId, level, message)`). No changes to the DB schema, `payroll-process.bpmn`, the 202 body or the event contracts without a referenced spec.
5. **Errors.** Validation maps to 400. No catch-all `Exception`/`RuntimeException` handler.
6. **Tests.** Every changed `src/main` behaviour has a matching `src/test` change.
7. **Files.** Nothing under `.idea/`, `target/`, no `*.iml`, `.env*`, keys, `settings.xml`, `application-local.*` or `.claude/settings.local.json`. No unrelated files; one concern per PR.

Output:
- **Verdict:** PASS, PASS WITH WARNINGS or FAIL
- **Findings:** `file:line`, the rule, and one or two sentences quoting the code
- **Files that shouldn't be included**
- **Missing tests**

This command does not run Maven. For a full review that also runs `mvn test` for the changed files, use the `payroll-review` skill.
