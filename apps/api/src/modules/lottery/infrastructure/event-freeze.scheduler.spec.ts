import { FreezeEventUseCase } from "../application/freeze-event.use-case";
import { EventFreezeRepository } from "../domain/event-freeze.repository";
import { EventFreezeScheduler } from "./event-freeze.scheduler";

describe("EventFreezeScheduler", () => {
  it("congela cada evento pendiente y aísla errores por evento", async () => {
    const repo = { findEventIdsDueForFreeze: jest.fn().mockResolvedValue(["a", "b"]) } as unknown as EventFreezeRepository;
    const freezeEvent = { execute: jest.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce({}) } as unknown as FreezeEventUseCase;
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    await new EventFreezeScheduler(repo, freezeEvent).sweep();
    expect(freezeEvent.execute).toHaveBeenCalledTimes(2);
    expect(freezeEvent.execute).toHaveBeenCalledWith("b", expect.any(Date));
  });
});
