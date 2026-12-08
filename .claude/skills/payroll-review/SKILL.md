---
name: payroll-review
description: Review the current payroll-backend change against the CLAUDE.md rules. Checks save-before-publish order, correlationId propagation, entity exposure, and stray files (.idea/, target/, secrets), then runs mvn test for the tests related to the changed files. Use before committing or opening a PR.
---

# payroll-review

Review the pending change in this repo against `CLAUDE.md`, then run the tests that cover it.
This skill only reports. Do not fix, commit, push or stage anything unless the user asks.

## 1. Collect the change

Run these from the repo root:

```bash
git rev-parse --abbrev-ref HEAD                 # current branch
git diff --name-status master...HEAD            # committed on this branch
git diff --name-status HEAD                     # staged + unstaged
git status --porcelain --untracked-files=all    # includes untracked files
git diff master...HEAD                          # full committed diff
git diff HEAD                                   # full working-tree diff
```

The change under review is the union of these. If the current branch is `master`, flag it:
CLAUDE.md says to work on a branch and open a PR.

Read `CLAUDE.md` again before reviewing. If it differs from the rules below, the file wins.

## 2. Check the diff against the CLAUDE.md rules

For each changed file, read enough of the surrounding code to judge it. Don't judge from diff hunks alone.

### Rule 1: save before publish
- In `PayrollService.reportPayroll` the order must be `validate -> repository.save -> sendPayroll(toEvent(saved)) -> sendLog`.
- Events must be built from the **saved** entity (`saved`), never from the `PayrollRequest`.
- Nothing may be published to Kafka when validation fails. Validation must throw before any `send*` call.
- In `saveCompleted`, the DB update must come before the log event.
- Flag any new Kafka `send`/`KafkaTemplate` call that runs before the matching save or outside this flow.

### Rule 2: correlationId
- It is generated **once**, in `PayrollService`. Flag any other `UUID.randomUUID()` or new correlationId generation.
- It must be passed through unchanged as:
  - the DB key (`PayrollRecord`)
  - the Kafka message key (topic `app.kafka.topic.payroll`)
  - the Camunda business key and process variable in `PayrollConsumer` / `payroll-process`
  - a field in every `LogEvent`, and present in every new or changed log line
- Flag any changed method signature, event mapping or delegate that drops it, renames it or regenerates it.

### Rule 3: never expose the entity
- Controllers must not accept or return `model/PayrollRecord`. Only `dto/*` types or explicit maps.
- Flag any new import of `PayrollRecord` in `controller/`.

### What NOT to do
- No changes to the DB schema, `payroll-process.bpmn`, the 202 success body `{correlationId, status: PENDING}`, or the `com.contracts:event-contracts` classes unless an agreed spec is referenced. If one is (for example a `spec-*.md`), check the change against it.
- No catch-all handlers: `@ExceptionHandler(Exception.class)` or `RuntimeException.class` mapped to 400 in `GlobalExceptionHandler` or anywhere else.
- Every behaviour change needs a test. Flag changed `src/main` logic with no matching change in `src/test`.
- One concern per PR. Flag unrelated files mixed into the change, for example docs images or a refactor bundled with a feature.

## 3. Check for files that must not be included

Look at every changed, staged and untracked path from step 1 and flag:
- anything under `.idea/` or `target/`, and `*.iml`
- likely secrets: `.env*`, `*.pem`, `*.key`, `*.p12`, `*.jks`, `settings.xml`, `credentials*`, `application-*.yml`/`.properties` with real values
- secret-looking content in the diff text: `password=`, `secret`, `token`, `apiKey`, `ghp_`, `BEGIN PRIVATE KEY`, JDBC URLs with inline credentials

Also check `.gitignore` covers `.idea/` and `target/`. If it doesn't, suggest adding them.
Untracked files are only a problem if they are about to be committed. Report them as a warning, not as a violation.

## 4. Run the tests for the changed files

Work out which test classes to run from the changed `.java` files:
- A changed test `src/test/java/**/FooTest.java` runs `FooTest`.
- A changed main class `src/main/java/**/Foo.java` runs `FooTest` (and `FooIT` if it exists) when that file exists under `src/test/java`. Search with Glob and don't guess.
- If a main class has no matching test, say so in the report. That counts toward "every behaviour change needs a test".

Then run them:

```bash
mvn test -Dtest="PayrollServiceTest,PayrollControllerTest" -Dsurefire.failIfNoSpecifiedTests=false
```

- Quote the `-Dtest` value. The default shell is PowerShell, which splits on commas.
- Run the full `mvn test` instead when `pom.xml`, `src/main/resources/**` (config, BPMN), shared config classes or `exception/GlobalExceptionHandler` changed, or when no test classes could be mapped.
- There is no `mvnw`. Use the local `mvn`.
- If the build fails because the `event-contracts` dependency can't be resolved, report that GitHub Packages credentials in `~/.m2/settings.xml` are missing. That is a setup problem, not a test failure.
- Never use `-DskipTests` or `-Dmaven.test.failure.ignore`, and never leave out a failing test to make the run pass.

## 5. Report

Give a short report in this order:

1. **Verdict:** `PASS`, `PASS WITH WARNINGS` or `FAIL`
2. **Rule violations:** each with `file:line`, the rule it breaks (Rule 1/2/3 or a What-NOT-to-do item), and why
3. **Files that shouldn't be included:** paths, and whether they are tracked, staged or untracked
4. **Missing tests:** main classes changed without a test change
5. **Test run:** the exact command, the pass/fail counts, and for any failure the test name with the key assertion or stack line

Quote real output. Don't summarize test results you didn't see. If a step couldn't run, say which one and why.
