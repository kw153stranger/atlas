package com.shop.order;

import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.*;

/** 결제 서비스 호출 (동기, ADR-0005). */
@FeignClient(name = "payment-service", path = "/payments")
public interface PaymentClient {

    @PostMapping
    ApproveResponse approve(@RequestBody ApproveRequest request);

    /** amount 만큼 환불한다. 결제 서비스는 금액 일부 환불도 지원한다. */
    @PostMapping("/{paymentId}/refunds")
    RefundResponse refund(@PathVariable String paymentId, @RequestParam long amount);

    record ApproveRequest(Long orderId, long amount, long point) {}
    record ApproveResponse(String paymentId, String status) {}
    record RefundResponse(String refundId, long refundedAmount) {}
}
