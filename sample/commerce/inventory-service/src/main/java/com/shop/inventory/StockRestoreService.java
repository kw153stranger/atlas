package com.shop.inventory;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class StockRestoreService {

    private final StockRepository stocks;
    private final StockReservationRepository reservations;

    /** 주문 전체 수량을 재고로 되돌린다. */
    @Transactional
    public void restore(Long orderId) {
        StockReservation reservation = reservations.getByOrderId(orderId);
        reservation.getItems()
                .forEach(item -> stocks.increase(item.productId(), item.quantity()));
        reservation.markRestored();
    }
}
