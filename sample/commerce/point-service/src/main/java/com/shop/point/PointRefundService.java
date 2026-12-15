// @atlas-file feat-point-refund
package com.shop.point;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class PointRefundService {

    private final PointBalanceRepository balances;
    private final PointHistoryRepository histories;

    @Transactional
    public void refund(Long userId, Long orderId, long amount) {
        PointBalance balance = balances.getByUserId(userId);
        balance.restore(amount);
        histories.save(PointHistory.refund(userId, orderId, amount));
    }
}
