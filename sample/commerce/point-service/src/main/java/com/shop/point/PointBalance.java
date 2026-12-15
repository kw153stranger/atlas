package com.shop.point;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import lombok.Getter;

@Entity
@Getter
public class PointBalance {

    @Id
    private Long userId;
    private long amount;

    public long available() {
        return amount;
    }

    public void deduct(long value) {
        if (value > amount) {
            throw new InsufficientPointException(userId, value);
        }
        amount -= value;
    }

    public void restore(long value) {
        amount += value;
    }
}
