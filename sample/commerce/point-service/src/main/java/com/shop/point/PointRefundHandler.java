// @atlas-file feat-point-refund
package com.shop.point;

import lombok.RequiredArgsConstructor;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
@RequiredArgsConstructor
public class PointRefundHandler {

    private final PointRefundService refundService;
    private final ProcessedEventRepository processedEvents;

    /** 주문 취소 이벤트 구독 (ADR-0007). 같은 이벤트가 두 번 와도 한 번만 환불한다. */
    @KafkaListener(topics = "order.canceled", groupId = "point-refund")
    @Transactional
    public void on(OrderCanceledEvent event) {
        if (isDuplicate(event.eventId())) {
            return;
        }
        if (event.usedPoint() > 0) {
            refundService.refund(event.userId(), event.orderId(), event.usedPoint());
        }
        processedEvents.save(new ProcessedEvent(event.eventId()));
    }

    boolean isDuplicate(String eventId) {
        return processedEvents.existsById(eventId);
    }
}
