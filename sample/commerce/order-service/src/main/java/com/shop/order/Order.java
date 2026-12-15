package com.shop.order;

import jakarta.persistence.*;
import lombok.Getter;

import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "orders")
@Getter
public class Order {

    @Id @GeneratedValue
    private Long id;
    private Long userId;
    private String paymentId;

    @Enumerated(EnumType.STRING)
    private OrderStatus status;

    @OneToMany(mappedBy = "order", cascade = CascadeType.ALL)
    private List<OrderLine> lines = new ArrayList<>();

    private long pointAmount;
    private String cancelReason;

    /** ADR-0003: 상태 변경은 changeStatus()로만 한다. */
    public void cancel(String reason) {
        changeStatus(OrderStatus.CANCELED);
        this.cancelReason = reason;
    }

    public long totalAmount() {
        return lines.stream().mapToLong(OrderLine::amount).sum();
    }

    public long usedPoint() {
        return pointAmount;
    }

    public boolean hasShippedLines() {
        return lines.stream().anyMatch(OrderLine::isShipped);
    }

    private void changeStatus(OrderStatus next) {
        if (!status.canMoveTo(next)) {
            throw new IllegalStateException(status + " → " + next);
        }
        this.status = next;
    }
}
