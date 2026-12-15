package com.shop.payment;

import lombok.RequiredArgsConstructor;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class PaymentRefundService {

    private final PaymentRepository paymentRepository;
    private final PgClient pgClient;
    private final PaymentLedger ledger;

    @Transactional
    public Refund refund(String paymentId, long amount) {
        Payment payment = paymentRepository.getById(paymentId);
        if (amount > payment.refundableAmount()) {
            throw new RefundExceedsPaymentException(paymentId, amount);
        }
        PgCancelResult result = pgClient.cancel(payment.getTid(), amount); // PG 부분 취소 지원
        Refund refund = payment.refund(amount, result.approvalNo());
        ledger.record(LedgerEntry.refund(payment, amount));
        return refund;
    }

    /** PG 응답 지연·실패 건 재시도. 재시도 한도는 PG사 회신을 기다리는 중 (T-120). */
    @Scheduled(fixedDelay = 60_000)
    public void retryFailed() {
        paymentRepository.findFailedRefunds()
                .forEach(r -> refund(r.getPaymentId(), r.getAmount()));
    }
}
