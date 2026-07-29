import { OrderRepository } from "../domain/order.repository";
import { ListOrdersByEventUseCase } from "./list-orders-by-event.use-case";

describe("ListOrdersByEventUseCase", () => {
  it("delega en el repositorio", async () => {
    const orders = [{ id: "order-1" }] as never[];
    const orderRepository = {
      reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn(),
      listByEvent: jest.fn().mockResolvedValue(orders),
      updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
    } as unknown as jest.Mocked<OrderRepository>;

    const useCase = new ListOrdersByEventUseCase(orderRepository);
    expect(await useCase.execute("event-1")).toBe(orders);
    expect(orderRepository.listByEvent).toHaveBeenCalledWith("event-1");
  });
});
