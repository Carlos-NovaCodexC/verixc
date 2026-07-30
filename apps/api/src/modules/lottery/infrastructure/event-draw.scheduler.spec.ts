import { EventRepository } from "../../campaigns/domain/event.repository";
import { RunEventDrawUseCase } from "../application/run-event-draw.use-case";
import { EventDrawScheduler } from "./event-draw.scheduler";

function makeEventRepository(overrides: Partial<jest.Mocked<EventRepository>> = {}): jest.Mocked<EventRepository> {
  return {
    create: jest.fn(), findById: jest.fn(), listByCampaign: jest.fn(), update: jest.fn(),
    updateReceivingWalletAddress: jest.fn(), findDueForBlockchainDraw: jest.fn().mockResolvedValue([]),
    delete: jest.fn(), ...overrides,
  };
}

describe("EventDrawScheduler", () => {
  it("llama a RunEventDrawUseCase por cada evento due, uno por uno", async () => {
    const eventRepository = makeEventRepository({
      findDueForBlockchainDraw: jest.fn().mockResolvedValue([{ id: "event-1" }, { id: "event-2" }]),
    });
    const runEventDraw = { execute: jest.fn().mockResolvedValue(undefined) } as unknown as RunEventDrawUseCase;
    const scheduler = new EventDrawScheduler(runEventDraw, eventRepository);

    await scheduler.sweep();

    expect(runEventDraw.execute).toHaveBeenCalledWith("event-1");
    expect(runEventDraw.execute).toHaveBeenCalledWith("event-2");
    expect(runEventDraw.execute).toHaveBeenCalledTimes(2);
  });

  it("aísla errores por evento: si uno falla, los demás igual se procesan", async () => {
    const eventRepository = makeEventRepository({
      findDueForBlockchainDraw: jest.fn().mockResolvedValue([{ id: "event-1" }, { id: "event-2" }]),
    });
    const runEventDraw = {
      execute: jest.fn()
        .mockRejectedValueOnce(new Error("RPC caído"))
        .mockResolvedValueOnce(undefined),
    } as unknown as RunEventDrawUseCase;
    const scheduler = new EventDrawScheduler(runEventDraw, eventRepository);

    await expect(scheduler.sweep()).resolves.not.toThrow();

    expect(runEventDraw.execute).toHaveBeenCalledTimes(2);
  });
});
