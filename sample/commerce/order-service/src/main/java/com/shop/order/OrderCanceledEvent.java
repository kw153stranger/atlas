// @atlas-file feat-point-refund
package com.shop.order;

import java.time.Instant;

/**
 * 주문 취소 이벤트 (토픽: order.canceled).
 * 포인트 서비스가 구독해 사용 포인트를 복원한다. ADR-0007
 */
public record OrderCanceledEvent(
        String eventId,
        Long orderId,
        Long userId,
        long usedPoint,
        Instant canceledAt
) {}
