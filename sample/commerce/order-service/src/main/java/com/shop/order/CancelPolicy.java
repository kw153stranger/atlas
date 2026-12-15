package com.shop.order;

import org.springframework.stereotype.Component;

import java.util.EnumSet;
import java.util.Set;

@Component
public class CancelPolicy {

    private static final Set<OrderStatus> CANCELABLE =
            EnumSet.of(OrderStatus.CREATED, OrderStatus.PAID, OrderStatus.PREPARING);

    private static final long PREPARING_FEE = 3_000L;

    public boolean canCancel(Order order) {
        return CANCELABLE.contains(order.getStatus());
    }

    public long cancelFee(Order order) {
        return order.getStatus() == OrderStatus.PREPARING ? PREPARING_FEE : 0L;
    }

    /** 부분 취소를 막는 임시 규칙: 일부라도 출고된 주문은 취소할 수 없다. */
    public boolean isWholeOrderOnly() {
        return true;
    }
}
