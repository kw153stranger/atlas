package com.shop.order;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.UUID;

/**
 * 주문 취소 유스케이스.
 * 설계: .atlas/wiki/order-cancel.md · 결정: ADR-0005, ADR-0007
 */
@Service
@RequiredArgsConstructor
public class OrderService {

    private final OrderRepository orderRepository;
    private final CancelPolicy cancelPolicy;
    private final PaymentClient paymentClient;
    private final InventoryClient inventoryClient;
    // @atlas-begin feat-point-refund
    private final OrderEventPublisher eventPublisher;
    private final Clock clock;
    // @atlas-end

    @Transactional
    public Order cancelOrder(Long orderId, String reason) {
        Order order = orderRepository.findById(orderId)
                .orElseThrow(() -> new OrderNotFoundException(orderId));
        validateCancelable(order);

        // ADR-0005: 결제 환불은 동기 호출. 실패하면 취소를 확정하지 않는다.
        requestRefund(order);
        inventoryClient.restore(order.getId());

        order.cancel(reason);
        orderRepository.save(order);
        // @atlas-begin feat-point-refund
        publishCanceled(order); // ADR-0007: 포인트는 이벤트로 환불 (주문 → 포인트 직접 참조 금지)
        // @atlas-end
        return order;
    }

    void validateCancelable(Order order) {
        if (!cancelPolicy.canCancel(order)) {
            throw new NotCancelableException(order.getId(), order.getStatus());
        }
        if (cancelPolicy.isWholeOrderOnly() && order.hasShippedLines()) {
            throw new NotCancelableException(order.getId(), order.getStatus());
        }
    }

    void requestRefund(Order order) {
        long fee = cancelPolicy.cancelFee(order);
        paymentClient.refund(order.getPaymentId(), order.totalAmount() - fee);
    }
    // @atlas-begin feat-point-refund

    void publishCanceled(Order order) {
        eventPublisher.publish(new OrderCanceledEvent(
                UUID.randomUUID().toString(),
                order.getId(),
                order.getUserId(),
                order.usedPoint(),
                Instant.now(clock)));
    }
    // @atlas-end
}
