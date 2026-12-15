package com.shop.order;

import jakarta.persistence.*;
import lombok.Getter;

@Entity
@Getter
public class OrderLine {

    @Id @GeneratedValue
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    private Order order;

    private Long productId;
    private int quantity;
    private long price;
    private boolean shipped;

    public long amount() {
        return price * quantity;
    }

    public boolean isShipped() {
        return shipped;
    }
}
