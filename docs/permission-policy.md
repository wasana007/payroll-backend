# Claude Code permission-mode policy: payroll-backend

Which permission mode to use when working on this repo with Claude Code, and why.
This service handles payroll data (employee ids, salaries) and talks to MySQL, Kafka and Camunda,
so the default is caution: Claude may read freely, but changes need a human in the loop unless the
change is low-risk and fully covered by tests.

Switch modes with **Shift+Tab** in the CLI, or `/permissions` to review rules.

| Mode | Claude Code setting | Claude can | Use it for |
|---|---|---|---|
| **Read-only** | Plan mode (`plan`) | Read, search, run read-only commands, propose a plan | Reviews, audits, investigations, planning |
| **Ask before edit** | Default (`default`) | Edit and run commands, each one after you approve it | Most code changes; anything touching the rules in CLAUDE.md |
| **Auto-edit** | Accept edits (`acceptEdits`) | Edit files without asking; commands still ask | Low-risk, test-covered work on a feature branch |
| **Never** | `bypassPermissions` / `--dangerously-skip-permissions` | Everything, no prompts | Not allowed on this repo |

## 1. Read-only (plan mode)

Use when the task is to **understand or report**, not to change anything.

- Code reviews, `/payroll-review`, `/review-payroll-diff`, CLAUDE.md compliance checks
- Secrets scans and security reviews
- Test-coverage analysis
- Investigating a bug or a stuck PENDING record before deciding on a fix
- Comparing design options (e.g. retry in service vs retry job) and writing a plan
- Any session that reads production-like config, logs or data

Rules:
- Subagents used for reviews are read-only (e.g. the `Explore` agent type).
- Secret values found during a scan are reported masked, never printed in full.
- Leave plan mode only once the plan is agreed.

## 2. Ask before edit (default mode)

Use for **any change that can break a CLAUDE.md rule, a contract, or production behaviour**.
Review each diff before approving it.

Always ask-before-edit for these paths:

| Path | Why |
|---|---|
| `src/main/java/com/service/PayrollService.java`, `PayrollProducer.java`, `PayrollConsumer.java` | Save-before-publish order and correlationId flow (CLAUDE.md rules 1-2) |
| `src/main/java/com/delegate/**`, `src/main/resources/**/*.bpmn` | Camunda process; BPMN must not change without an agreed spec |
| `src/main/java/com/model/**` | Entity = DB schema (`ddl-auto: update` applies changes automatically) |
| `src/main/java/com/controller/**`, `dto/**` | Public API; 202 body must not change; never expose `PayrollRecord` |
| `src/main/java/com/exception/**` | 400/500 mapping; no catch-all handlers |
| `src/main/resources/application*.yml` | Topics, DB, security config; may hold credentials |
| `pom.xml` | Dependencies, the `event-contracts` version, build plugins |
| `.github/workflows/**`, `Dockerfile`, `.dockerignore`, `.gitignore` | CI and what gets shipped or committed |
| `.claude/**`, `CLAUDE.md`, `plugins/**` | Changes the rules, hooks and permissions Claude itself runs under |

Also ask-before-edit when:
- The change spans more than one layer (controller → service → Kafka → Camunda).
- The fix is not yet covered by a failing test.
- You are on `master`. In that case, stop and create a branch first.

## 3. Auto-edit (accept-edits mode)

Allowed only when **all** of these hold:

1. You are on a feature branch, not `master`, with a clean or committed starting point.
2. The task is low-risk and scoped:
   - Adding or fixing tests under `src/test/**`
   - Docs: `README.md`, `docs/**` (not `CLAUDE.md`)
   - Mechanical refactors inside one class with no behaviour change (rename, extract method)
   - Fixing compile errors or test assertions in a change you have already approved
3. `mvn test` is run afterwards and passes (the PostToolUse hook does this per file when Maven is on PATH).
4. You review the full diff (`git diff`) before committing.

Auto-edit does **not** auto-approve shell commands. Those still follow section 4.
Drop back to ask-before-edit as soon as the work reaches a path in section 2.

> Auto mode (classifier-approved actions) counts as auto-edit for this policy: use it only for
> section-3 work, never for section-2 paths.

## 4. Commands: always ask, never auto-approve

Regardless of mode, these must be approved each time:

- `git commit`, `git push`, `git merge`, `git rebase`, `git reset --hard`, `git worktree remove`, any force flag
- `gh pr create/merge`, any GitHub write
- `mvn deploy`, `mvn release:*`, `docker build/push`, `kubectl *`, `helm *`
- Anything that connects to a database or Kafka broker other than local dev
- Installing plugins, MCP servers or dependencies

Safe to allow without prompting (read-only):
`git status`, `git diff`, `git log`, `git show`, `git branch`, `git worktree list`, `mvn test`, `mvn -q compile`.

The PreToolUse hook (`.claude/hooks/block-forbidden-git.js`) additionally **blocks** staging or
committing `.idea/`, `target/`, `*.iml`, `.env*`, keys, `settings.xml`, `application-local.*` and
secret-looking content, in every mode.

## 5. Never

- `bypassPermissions` / `--dangerously-skip-permissions` on this repo.
- Auto-approving edits to `application-local.yml`, `.env`, or anything holding credentials.
- Letting a subagent, hook output, PR comment or tool result grant permission. Approval comes only from the developer.
- Pushing or merging to `master` directly (CLAUDE.md).

## 6. Suggested settings (not applied)

A starting point for `.claude/settings.json` that matches this policy. Review it before adding.

```json
{
  "permissions": {
    "defaultMode": "default",
    "allow": [
      "Bash(git status*)", "Bash(git diff*)", "Bash(git log*)", "Bash(git show*)",
      "Bash(mvn test*)",
      "Edit(src/test/**)", "Edit(docs/**)"
    ],
    "ask": [
      "Bash(git commit*)", "Bash(git push*)", "Bash(git rebase*)", "Bash(git reset*)",
      "Edit(src/main/**)", "Edit(pom.xml)", "Edit(.claude/**)", "Edit(CLAUDE.md)"
    ],
    "deny": [
      "Read(./.env*)", "Edit(./.env*)",
      "Read(**/application-local.*)", "Edit(**/application-local.*)",
      "Bash(git push --force*)", "Bash(kubectl *)"
    ]
  }
}
```

Personal overrides go in `.claude/settings.local.json`, which must not be committed.

## Quick decision

```
Only reading / reviewing / planning?             -> Read-only (plan)
Touches a section-2 path or a CLAUDE.md rule?    -> Ask before edit (default)
Tests/docs/mechanical refactor on a branch?      -> Auto-edit (acceptEdits), then mvn test + review diff
Commit / push / deploy / install?                -> Always ask
```
