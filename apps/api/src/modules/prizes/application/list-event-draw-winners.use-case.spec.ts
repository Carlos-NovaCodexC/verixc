import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { EventDrawWinnerListRepository } from "../domain/event-draw-winner-list.repository";
import { ListEventDrawWinnersUseCase } from "./list-event-draw-winners.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x", eventDate: new Date(),
  selectionMethod: "LOTTERY" as const, digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1,
  salesCutoffMinutes: 120, receivingWalletAddress: null, lotteryName: null, prizeAmount: "100", prizeCurrency: "USDT_BEP20" as const, drawRuleVersion: 2, status: "FINALIZADA" as const,
  createdAt: new Date(), updatedAt: new Date(),
};

describe("ListEventDrawWinnersUseCase", () => {
  it("lanza NotFoundException si el evento no pertenece a la campaña", async () => {
    const eventRepository = { findById: jest.fn().mockResolvedValue({ ...baseEvent, campaignId: "otra" }) } as unknown as EventRepository;
    const winnerListRepository = { listByEvent: jest.fn(), findById: jest.fn() } as unknown as EventDrawWinnerListRepository;
    const useCase = new ListEventDrawWinnersUseCase(eventRepository, winnerListRepository);

    await expect(useCase.execute("campaign-1", "event-1")).rejects.toThrow(NotFoundException);
  });

  it("devuelve la lista de ganadores del repositorio", async () => {
    const eventRepository = { findById: jest.fn().mockResolvedValue(baseEvent) } as unknown as EventRepository;
    const items = [{ eventDrawWinnerId: "w1" }];
    const winnerListRepository = { listByEvent: jest.fn().mockResolvedValue(items), findById: jest.fn() } as unknown as EventDrawWinnerListRepository;
    const useCase = new ListEventDrawWinnersUseCase(eventRepository, winnerListRepository);

    const result = await useCase.execute("campaign-1", "event-1");

    expect(result).toBe(items);
  });
});
