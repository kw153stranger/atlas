package com.shop.order;

import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class OrderCreateService {

    private final PriceCalculator priceCalculator;
    private final OrderRepository orderRepository;
    private final PaymentClient paymentClient;
    private final InventoryClient inventoryClient;

    @Transactional
    public Order createOrder(CreateOrderCommand command) {
        validateCart(command.cart());
        Price price = priceCalculator.calculate(command.lines(), command.coupons());
        Order order = orderRepository.save(Order.create(command.userId(), command.lines(), price));
        inventoryClient.reserve(order.getId(), command.lineQuantities());
        paymentClient.approve(new PaymentClient.ApproveRequest(order.getId(), price.payAmount(), price.point()));
        return order;
    }

    void validateCart(Cart cart) {
        if (cart.isEmpty()) {
            throw new IllegalArgumentException("장바구니가 비어 있습니다");
        }
    }
}
