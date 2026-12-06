# Spec: Request Validation for `POST /api/v1/payroll`

## Problem

Input validation for payroll submissions is incomplete and returns the wrong HTTP status:

- Validation exists only in `PayrollService.validate()` (`src/main/java/com/service/PayrollService.java`), as manual `if` checks that throw `IllegalArgumentException`.
- `PayrollRequest` (`src/main/java/com/dto/PayrollRequest.java`) has no Bean Validation annotations.
- `PayrollController.submitPayroll` does not annotate its `@RequestBody` with `@Valid`.
- `pom.xml` does not include `spring-boot-starter-validation`, so `jakarta.validation` constraints are not available.
- No exception handler exists, so invalid input surfaces as an unhandled exception and the client receives **500 Internal Server Error** instead of **400 Bad Request**.

## Constraints

- Do **not** change the database schema (`PayrollRecord` entity / `payroll_records` table).
- Do **not** change the API response format for the success case (`202 Accepted` with `{ "correlationId": ..., "status": "PENDING" }`).
- Do **not** change `CalculateTaxDelegate`.
- Do **not** change the Camunda BPMN (`src/main/resources/payroll-process.bpmn`).

## Acceptance Criteria

1. **Salary must be > 0.**
   If `salary` is missing, zero, or negative, the endpoint returns **400 Bad Request**, the payroll record is **not saved** to the database, and **no event is published** to Kafka.
2. **Month must match `YYYY-MM` format.**
   If `month` is missing or does not match `YYYY-MM` (e.g. `2026-13`, `2026-1`, `Jan-2026`, `202601`), the endpoint returns **400 Bad Request**.
3. **employeeId must not be null or empty.**
   If `employeeId` is null, empty, or blank, the endpoint returns **400 Bad Request**.
4. **Unit tests cover all three cases above.**
   Each rejection case is covered by at least one test asserting the 400 status. The salary tests also verify that nothing is saved to the repository and nothing is sent to Kafka.

## Out of Scope

- Validation of the Kafka consumer path (`PayrollConsumer`) or Camunda process variables.
- Validation of `GET /api/v1/payroll/{correlationId}`.
- Validation of the unused `employer` field.
- Upper bounds or decimal-precision rules for `salary`.
- Any use of the `FAILED` status, retry logic, or dead-letter topics.
- Changes to security, CORS, or authentication configuration.
- Changes to the success-case response body or status code.

## Open Questions

- **Error response body:** the spec requires 400 but does not define the body shape (e.g. Spring's default error body vs. a list of field errors). To be decided before implementation.
- **Existing `PayrollService.validate()`:** keep it as a defensive guard (and make it consistent with the new rules, e.g. the `YYYY-MM` format), or remove it once controller-level validation exists.
