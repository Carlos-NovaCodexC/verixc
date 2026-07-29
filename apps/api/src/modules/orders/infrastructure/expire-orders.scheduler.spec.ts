import { ExpireOrdersUseCase } from "../application/expire-orders.use-case";
import { ExpireOrdersScheduler } from "./expire-orders.scheduler";

describe("ExpireOrdersScheduler", () => {
  it("invoca ExpireOrdersUseCase.execute al correr el barrido", async () => {
    const expireOrders = { execute: jest.fn().mockResolvedValue(2) } as unknown as ExpireOrdersUseCase;
    const scheduler = new ExpireOrdersScheduler(expireOrders);

    await scheduler.sweep();

    expect(expireOrders.execute).toHaveBeenCalled();
  });
});
