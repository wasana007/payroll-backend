# CLAUDE.md — payroll-backend

## Project overview
Spring Boot 3.2 / Java 21 service that accepts payroll submissions, persists them, and calculates tax asynchronously through Kafka and a Camunda 7 BPMN process.
API: `POST /api/v1/payroll` (returns `202 {correlationId, status: PENDING}`) and `GET /api/v1/payroll/{correlationId}`.
Event classes (`PayrollEvent`, `LogEvent`) come from the shared `com.contracts:event-contracts` package (GitHub Packages; needs `github` credentials in `~/.m2/settings.xml`).

## Architecture flow
```
PayrollController  (@Valid PayrollRequest DTO)
  -> PayrollService.reportPayroll   validate -> repository.save -> publish
  -> Kafka topic app.kafka.topic.payroll   (key = correlationId)
  -> PayrollConsumer                       (@KafkaListener)
  -> Camunda "payroll-process"             (businessKey = correlationId)
       CalculateTaxDelegate -> SaveCompletedDelegate -> PayrollService.saveCompleted
```
Log events go to `app.kafka.topic.payroll-log`. Validation errors map to 400 in `exception/GlobalExceptionHandler`.

## Rules
1. **Save to DB before publishing to Kafka.** Order in `reportPayroll` is `validate -> save -> sendPayroll(toEvent(saved)) -> sendLog`. Build events from the *saved* entity, never from the request. Same in `saveCompleted`: update DB, then log.
2. **Pass `correlationId` through every layer.** It is generated once in `PayrollService`, then used as the DB key, the Kafka message key, the Camunda business key and process variable, and in every log line and `LogEvent`. Never generate a second one or drop it.
3. **Never expose the entity.** Controllers take and return DTOs (`dto/PayrollRequest`, `dto/PayrollResponse`) or explicit maps. `model/PayrollRecord` stays inside service/repository.

## Commands
```bash
mvn test                                   # all tests (same as CI)
mvn test -Dtest=PayrollControllerTest      # one class
mvn clean install -DskipTests              # build only
```
There is no `mvnw` in the repo; use a local Maven install.

## What NOT to do
- Don't publish to Kafka before the DB save, or when validation fails.
- Don't return or accept `PayrollRecord` in a controller.
- Don't change the DB schema, BPMN (`payroll-process.bpmn`), the 202 success body, or the event contracts without an agreed spec.
- Don't add catch-all handlers (`Exception`/`RuntimeException` -> 400); they hide real 500s.
- Don't skip tests or merge with failing CI; every behaviour change needs a test.
- Don't commit `.idea/`, `target/`, secrets, or unrelated files; keep one concern per PR.
- Don't push, merge or commit to `master` directly; work on a branch and open a PR.
