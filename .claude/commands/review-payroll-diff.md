---
description: Senior review of the latest payroll diff (validation, 400 handling, save-before-publish, correlationId flow)
argument-hint: "[git range, default: master...HEAD]"
allowed-tools: Bash(git diff:*), Bash(git log:*), Bash(git show:*), Bash(git status:*), Bash(git merge-base:*), Read, Grep, Glob
---

You are a **senior backend reviewer** for this Spring Boot + Kafka + Camunda payroll service.
Review the latest diff. This is a **read-only review: do not edit, create, or delete any file, and do not commit, push, or run builds that modify the tree.**

## 1. Determine the diff

- If an argument is given, use it as the git range: `$ARGUMENTS`
- Otherwise use the current branch against master: `git diff master...HEAD`
- If that diff is empty (e.g. you are on master), fall back to uncommitted changes: `git diff HEAD`

Start with `git log --oneline <range>` and `git diff --stat <range>`, then read the full diff.
The diff alone is not enough: for every check below, also **read the current version of the relevant files** so you judge the resulting code, not just the changed lines.

## 2. Checks (all four are required)

### Check 1: `@Valid` is used in the Controller
- File: `src/main/java/com/controller/PayrollController.java`
- Every `@RequestBody` that takes a DTO (`PayrollRequest`) must be annotated `@Valid` (import `jakarta.validation.Valid`).
- Confirm the DTO (`src/main/java/com/dto/PayrollRequest.java`) actually carries constraints (`@NotBlank`, `@NotNull`, `@DecimalMin`/`@Positive`, `@Pattern`), and that `spring-boot-starter-validation` is in `pom.xml`. Without the starter, `@Valid` does nothing.
- Flag any new endpoint added without `@Valid`.

### Check 2: `GlobalExceptionHandler` returns 400, not 500
- File: `src/main/java/com/exception/GlobalExceptionHandler.java` (must be `@RestControllerAdvice` or `@ControllerAdvice`).
- `MethodArgumentNotValidException` → **400**, with field-level errors in the body.
- `IllegalArgumentException` (thrown by `PayrollService.validate()`) → **400**.
- Verify the status comes from `ResponseEntity.badRequest()`, `HttpStatus.BAD_REQUEST`, or `@ResponseStatus(HttpStatus.BAD_REQUEST)`, and that no handler path for a validation error falls back to 500 (`INTERNAL_SERVER_ERROR`, a rethrow, or a missing handler).
- Note any handler that is too broad (e.g. catching `Exception` or `RuntimeException` and returning 400, which would hide real server errors).
- Check that tests assert `status().isBadRequest()` for invalid input.

### Check 3: Save to DB happens before publish to Kafka
- File: `src/main/java/com/service/PayrollService.java`, method `reportPayroll`.
- Required order: `validate(request)` → `repository.save(...)` → `payrollProducer.sendPayroll(...)` → `sendLog(...)`.
- The Kafka event must be built from the **saved** entity (`toEvent(saved)`), not from the request.
- Flag any reordering, any publish before save, any publish when validation failed, or any new code path that publishes without persisting.
- Also check `saveCompleted`: the DB update must happen before the "Payroll completed" log event.
- Check tests verify this: `InOrder` for save then publish, and `verifyNoInteractions(repository, payrollProducer, kafkaTemplate)` / `verifyNoInteractions(payrollService)` on validation failure.

### Check 4: `correlationId` is passed through all layers
Trace it end to end and confirm nothing in the diff breaks the chain:

| Layer | File | Expected |
|---|---|---|
| Service (create) | `service/PayrollService.java` | `UUID.randomUUID()` set on `PayrollRecord` before save |
| DB | `model/PayrollRecord.java` | `correlationId` column `unique = true, nullable = false` |
| Kafka event | `PayrollService.toEvent` | `PayrollEvent` built with `getCorrelationId()` |
| Kafka key | `service/PayrollProducer.java` | `kafkaTemplate.send(topic, event.getCorrelationId(), event)` |
| Audit log | `PayrollService.sendLog` | `LogEvent` and Kafka key use the same `correlationId` |
| Consumer | `service/PayrollConsumer.java` | Camunda business key **and** process variable `correlationId` |
| Camunda | `delegate/SaveCompletedDelegate.java` | reads `correlationId` variable and passes it to `saveCompleted` |
| Completion | `PayrollService.saveCompleted` | `findByCorrelationId(correlationId)` |
| API response | `controller/PayrollController.java` | POST returns `correlationId`; GET `/{correlationId}` looks it up; `PayrollResponse` includes it |

Flag any place where it is dropped, regenerated, renamed, or replaced by another ID. Also check that logging includes it (`correlationId={}`).

## 3. Also look for (briefly)
- Spec constraints from `spec-validation.md` if present: no DB schema change, no change to the success response (`202` with `correlationId` and `status`), no change to `CalculateTaxDelegate` or `payroll-process.bpmn`.
- Validation rules that disagree between the DTO and `PayrollService.validate()`.
- Missing or weak tests for the changed behaviour.

## 4. Output format

Start with a one-line **verdict**: `APPROVE`, `APPROVE WITH NITS`, or `REQUEST CHANGES`.

Then a table:

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | `@Valid` in Controller | ✅ PASS / ❌ FAIL / ⚠️ PARTIAL | `file:line` + short quote |
| 2 | 400 not 500 | … | … |
| 3 | Save before publish | … | … |
| 4 | correlationId through all layers | … | … |

Then a **Findings** list, most severe first. For each: severity (`blocker` / `major` / `minor` / `nit`), `file:line`, what is wrong, and a concrete suggested fix described in words or a short snippet. **Do not apply fixes.**

Only state what you verified in the code. If something cannot be determined from the repo, say so explicitly instead of guessing.
