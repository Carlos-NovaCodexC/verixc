import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../domain/event.repository";
import { GetEventUseCase } from "./get-event.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 3,
  maxBuyersPerNumber: 5, status: "BORRADOR" as const, createdAt: new Date(), updatedAt: new Date(),
};

describe("GetEventUseCase", () => {
  it("devuelve el evento si existe y pertenece a la campaña", async () => {
    const eventRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent), listByCampaign: jest.fn(),
      update: jest.fn(), updateReceivingWalletAddress: jest.fn(), findDueForBlockchainDraw: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<EventRepository>;

    const useCase = new GetEventUseCase(eventRepository);
    expect(await useCase.execute("campaign-1", "event-1")).toBe(baseEvent);
  });

  it("lanza NotFoundException si pertenece a otra campaña", async () => {
    const eventRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...baseEvent, campaignId: "otra" }),
      listByCampaign: jest.fn(), update: jest.fn(), updateReceivingWalletAddress: jest.fn(), findDueForBlockchainDraw: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<EventRepository>;

    const useCase = new GetEventUseCase(eventRepository);
    await expect(useCase.execute("campaign-1", "event-1")).rejects.toThrow(NotFoundException);
  });
});
