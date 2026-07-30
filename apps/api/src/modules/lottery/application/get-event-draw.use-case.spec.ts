import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { EventDrawRepository } from "../domain/event-draw.repository";
import { GetEventDrawUseCase } from "./get-event-draw.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x", eventDate: new Date(),
  selectionMethod: "LOTTERY" as const, digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1,
  salesCutoffMinutes: 120, receivingWalletAddress: null, status: "ACTIVA" as const,
  createdAt: new Date(), updatedAt: new Date(),
};

function makeEventRepository(overrides = {}): jest.Mocked<EventRepository> {
  return {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent), listByCampaign: jest.fn(),
    update: jest.fn(), updateReceivingWalletAddress: jest.fn(), findDueForBlockchainDraw: jest.fn(),
    delete: jest.fn(), ...overrides,
  } as jest.Mocked<EventRepository>;
}

function makeEventDrawRepository(overrides = {}): jest.Mocked<EventDrawRepository> {
  return {
    claimAttempt: jest.fn(), findByEventId: jest.fn().mockResolvedValue(null),
    rescheduleWithoutProgress: jest.fn(), recordFailedAttempt: jest.fn(), completeDraw: jest.fn(),
    ensureExistsForManualEntry: jest.fn(), ...overrides,
  } as jest.Mocked<EventDrawRepository>;
}

describe("GetEventDrawUseCase", () => {
  it("lanza NotFoundException si el evento no pertenece a la campaña", async () => {
    const eventRepository = makeEventRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, campaignId: "otra" }) });
    const eventDrawRepository = makeEventDrawRepository();
    const useCase = new GetEventDrawUseCase(eventRepository, eventDrawRepository);

    await expect(useCase.execute("campaign-1", "event-1")).rejects.toThrow(NotFoundException);
  });

  it("devuelve null si todavía no existe ningún EventDraw para el evento", async () => {
    const eventRepository = makeEventRepository();
    const eventDrawRepository = makeEventDrawRepository();
    const useCase = new GetEventDrawUseCase(eventRepository, eventDrawRepository);

    const result = await useCase.execute("campaign-1", "event-1");

    expect(result).toBeNull();
  });
});
