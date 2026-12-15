package com.shop.order;

import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@FeignClient(name = "inventory-service", path = "/stocks")
public interface InventoryClient {

    @PostMapping("/reservations")
    void reserve(@RequestParam Long orderId, @RequestBody List<LineQuantity> lines);

    /** 주문 전체 수량을 재고로 되돌린다. */
    @PostMapping("/restore")
    void restore(@RequestParam Long orderId);

    record LineQuantity(Long productId, int quantity) {}
}
