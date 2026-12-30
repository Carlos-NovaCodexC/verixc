import { EventRepository } from "../../campaigns/domain/event.repository";
import { RunEventDrawAbUseCase } from "../application/run-event-draw-ab.use-case";
import { RunEventDrawUseCase } from "../application/run-event-draw.use-case";
import { EventDrawScheduler } from "./event-draw.scheduler";

function makeEventRepository(overrides: Partial<jest.Mocked<EventRepository>> = {}): jest.Mocked<EventRepository> {
  return {
    create: jest.fn(), findById: jest.fn(), listByCampaign: jest.fn(), update: jest.fn(), findDueForBlockchainDraw: jest.fn().mockResolvedValue([]),
    delete: jest.fn(), ...overrides,
  };
}

describe("EventDrawScheduler", () => {
  it("llama a RunEventDrawUseCase por cada evento due, uno por uno", async () => {
    const eventRepository = makeEventRepository({
      findDueForBlockchainDraw: jest.fn().mockResolvedValue([{ id: "event-1", drawRuleVersion: 1 }, { id: "event-2", drawRuleVersion: 1 }]),
    });
    const runEventDraw = { execute: jest.fn().mockResolvedValue(undefined) } as unknown as RunEventDrawUseCase;
    const runAb = { execute: jest.fn() } as unknown as RunEventDrawAbUseCase;
    const scheduler = new EventDrawScheduler(runEventDraw, eventRepository, runAb);

    await scheduler.sweep();

    expect(runEventDraw.execute).toHaveBeenCalledWith("event-1");
    expect(runEventDraw.execute).toHaveBeenCalledWith("event-2");
    expect(runEventDraw.execute).toHaveBeenCalledTimes(2);
  });

  it("aísla errores por evento: si uno falla, los demás igual se procesan", async () => {
    const eventRepository = makeEventRepository({
      findDueForBlockchainDraw: jest.fn().mockResolvedValue([{ id: "event-1", drawRuleVersion: 1 }, { id: "event-2", drawRuleVersion: 1 }]),
    });
    const runEventDraw = {
      execute: jest.fn()
        .mockRejectedValueOnce(new Error("RPC caído"))
        .mockResolvedValueOnce(undefined),
    } as unknown as RunEventDrawUseCase;
    const runAb = { execute: jest.fn() } as unknown as RunEventDrawAbUseCase;
    const scheduler = new EventDrawScheduler(runEventDraw, eventRepository, runAb);

    await expect(scheduler.sweep()).resolves.not.toThrow();

    expect(runEventDraw.execute).toHaveBeenCalledTimes(2);
  });

  it("despacha por drawRuleVersion: v2 usa la regla A+B, v1 la original", async () => {
    const eventRepository = makeEventRepository({
      findDueForBlockchainDraw: jest.fn().mockResolvedValue([{ id: "old", drawRuleVersion: 1 }, { id: "new", drawRuleVersion: 2 }]),
    });
    const runEventDraw = { execute: jest.fn() } as unknown as RunEventDrawUseCase;
    const runAb = { execute: jest.fn() } as unknown as RunEventDrawAbUseCase;
    await new EventDrawScheduler(runEventDraw, eventRepository, runAb).sweep();
    expect(runEventDraw.execute).toHaveBeenCalledWith("old");
    expect(runAb.execute).toHaveBeenCalledWith("new");
    expect(runEventDraw.execute).not.toHaveBeenCalledWith("new");
  });
});
