package com.shop.payment;

import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

@RestController
@RequiredArgsConstructor
public class RefundController {

    private final PaymentRefundService refundService;

    @PostMapping("/payments/{paymentId}/refunds")
    public RefundResponse refund(@PathVariable String paymentId, @RequestParam long amount) {
        return RefundResponse.from(refundService.refund(paymentId, amount));
    }

    /** CS 수기 환불 (운영자 요청). */
    @PostMapping("/refunds/manual")
    public RefundResponse manualRefund(@RequestBody ManualRefundRequest request) {
        return RefundResponse.from(refundService.refund(request.paymentId(), request.amount()));
    }
}
