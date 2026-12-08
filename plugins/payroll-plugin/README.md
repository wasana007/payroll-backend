# payroll-plugin

Claude Code plugin for `payroll-backend`.

| Part | Path | What it does |
|---|---|---|
| Skill `payroll-review` | `skills/payroll-review/SKILL.md` | Full review of the change against CLAUDE.md, then `mvn test` for the changed files |
| Command `/review-payroll-diff [base]` | `commands/review-payroll-diff.md` | Quick rules-only review of the diff against `origin/master` (or `base`); no Maven |
| PreToolUse hook | `hooks/hooks.json` -> `scripts/block-forbidden-git.js` | Denies `git add`/`stage`/`commit` that would include `.idea/`, `target/`, `*.iml`, `.env*`, keys, `settings.xml`, `credentials*`, `application-local.*`, `.claude/settings.local.json`, or staged secret-looking content |
| PostToolUse hook | `hooks/hooks.json` -> `scripts/test-changed-file.js` | After Edit/Write, runs `mvn test` for the test class covering the edited file (full suite for `pom.xml` / resources) |

## Requirements
- Node.js on PATH (hook scripts).
- Maven: `mvn` on PATH, or `MVN_CMD` / `MAVEN_HOME` set. Without it the test hook only shows a warning.

## Notes
- The repo's `.claude/settings.json` defines the same two hooks. If you install this plugin in this repo, remove them there, or each hook runs twice.
- The test hook runs Maven after every edit; disable it in `/hooks` if that is too slow.
