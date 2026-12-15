package com.shop.order;

import org.springframework.stereotype.Component;

import java.util.List;

@Component
public class PriceCalculator {

    public Price calculate(List<OrderLine> lines, List<Coupon> coupons) {
        long subtotal = lines.stream().mapToLong(OrderLine::amount).sum();
        long discount = coupons.stream().mapToLong(c -> c.discountOf(subtotal)).sum();
        return new Price(subtotal, discount, 0L);
    }

    public Price applyPointUse(Price price, long amount) {
        return price.withPoint(Math.min(amount, price.payAmount()));
    }
}
