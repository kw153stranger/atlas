package com.shop.order;

import lombok.RequiredArgsConstructor;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
public class OrderEventPublisher {

    private final KafkaTemplate<String, Object> kafka;

    public void publishStatusChanged(Order order) {
        kafka.send("order.status-changed", order.getId().toString(),
                new OrderStatusChanged(order.getId(), order.getStatus().name()));
    }

    public void publishPaid(Order order) {
        kafka.send("order.paid", order.getId().toString(), new OrderPaid(order.getId()));
    }
    // @atlas-begin feat-point-refund

    /** 토픽 order.canceled. 키는 주문 ID라서 같은 주문의 이벤트 순서가 보장된다. */
    public void publish(OrderCanceledEvent event) {
        kafka.send("order.canceled", event.orderId().toString(), event);
    }
    // @atlas-end

    record OrderStatusChanged(Long orderId, String status) {}
    record OrderPaid(Long orderId) {}
}
