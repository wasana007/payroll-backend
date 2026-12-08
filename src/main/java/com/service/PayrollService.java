package com.service;

import com.contracts.logai.v1.LogEvent;
import com.contracts.payroll.v1.PayrollEvent;
import com.dto.PayrollRequest;
import com.model.PayrollRecord;
import com.repository.PayrollRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;
import java.util.regex.Pattern;

@Service
public class PayrollService {

    private static final Pattern MONTH_PATTERN = Pattern.compile("^\\d{4}-(0[1-9]|1[0-2])$");

    private final PayrollRepository repository;
    private final PayrollProducer payrollProducer;
    private final KafkaTemplate<String, Object> kafkaTemplate;

    @Value("${app.kafka.topic.payroll-log}")
    private String logTopic;

    public PayrollService(PayrollRepository repository,
                          PayrollProducer payrollProducer,
                          KafkaTemplate<String, Object> kafkaTemplate) {
        this.repository = repository;
        this.payrollProducer = payrollProducer;
        this.kafkaTemplate = kafkaTemplate;
    }

    public PayrollRecord findByCorrelationId(String correlationId) {
        return repository.findByCorrelationId(correlationId).orElse(null);
    }

    public PayrollRecord reportPayroll(PayrollRequest request) {

        validate(request);
        PayrollRecord saved = persistNew(request);
        publishCreated(saved);
        return saved;
    }

    public void saveCompleted(String correlationId, BigDecimal tax) {

        repository.findByCorrelationId(correlationId)
                .ifPresent(entry -> {
                    persistCompleted(entry, tax);
                    publishCompleted(correlationId, entry.getEmployeeId());
                });
    }

    // --- persistence ---

    private PayrollRecord persistNew(PayrollRequest request) {
        PayrollRecord payroll = new PayrollRecord();
        payroll.setEmployeeId(request.getEmployeeId());
        payroll.setSalary(request.getSalary());
        payroll.setMonth(request.getMonth());
        payroll.setCorrelationId(UUID.randomUUID().toString());
        payroll.setStatus(PayrollRecord.Status.PENDING);
        payroll.setTax(BigDecimal.ZERO);

        return repository.save(payroll);
    }

    private void persistCompleted(PayrollRecord entry, BigDecimal tax) {
        entry.setTax(tax);
        entry.setStatus(PayrollRecord.Status.COMPLETED);
        entry.setCompletedAt(LocalDateTime.now());

        repository.save(entry);
    }

    // --- Kafka publishing (always called after the DB save) ---

    private void publishCreated(PayrollRecord saved) {
        payrollProducer.sendPayroll(toEvent(saved));
        sendLog("Payroll created", saved.getCorrelationId(), saved.getEmployeeId());
    }

    private void publishCompleted(String correlationId, String employeeId) {
        sendLog("Payroll completed", correlationId, employeeId);
    }

    private PayrollEvent toEvent(PayrollRecord payrollRecord) {

        return new PayrollEvent(
                payrollRecord.getCorrelationId(),
                payrollRecord.getEmployeeId(),
                payrollRecord.getSalary(),
                payrollRecord.getMonth(),
                payrollRecord.getStatus().name()
        );
    }

    private void sendLog(String message, String correlationId, String employeeId) {
        // LogEvent(correlationId, employeeId, level, message); source is fixed to PAYROLL_SERVICE by the contract
        LogEvent event = new LogEvent(correlationId, employeeId, "INFO", message);
        kafkaTemplate.send(logTopic, correlationId, event);
    }

    // --- validation ---

    private void validate(PayrollRequest request) {
        if (request.getEmployeeId() == null || request.getEmployeeId().isBlank())
            throw new IllegalArgumentException("Employee ID must not be null or empty");
        if (request.getSalary() == null || request.getSalary().compareTo(BigDecimal.ZERO) <= 0)
            throw new IllegalArgumentException("Salary must be greater than 0");
        if (request.getMonth() == null || request.getMonth().isBlank())
            throw new IllegalArgumentException("Month is required");
        if (!MONTH_PATTERN.matcher(request.getMonth()).matches())
            throw new IllegalArgumentException("Month must be in YYYY-MM format");
    }
}