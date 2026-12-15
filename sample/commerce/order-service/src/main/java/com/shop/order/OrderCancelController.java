package com.shop.order;

import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/orders")
@RequiredArgsConstructor
public class OrderCancelController {

    private final OrderService orderService;

    /** 주문 전체 취소. 고객 앱과 운영자 콘솔이 함께 쓴다. */
    @PostMapping("/{orderId}/cancel")
    public CancelResponse cancel(@PathVariable Long orderId, @RequestBody CancelRequest request) {
        Order order = orderService.cancelOrder(orderId, request.reason());
        return CancelResponse.from(order);
    }

    public record CancelRequest(String reason) {}

    public record CancelResponse(Long orderId, String status) {
        static CancelResponse from(Order order) {
            return new CancelResponse(order.getId(), order.getStatus().name());
        }
    }
}
