import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";
import { ListReceivingWalletsUseCase } from "./list-receiving-wallets.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x", eventDate: new Date(),
  selectionMethod: "BLOCKCHAIN" as const, digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1,
  salesCutoffMinutes: 120, receivingWalletAddress: null, lotteryName: null, prizeAmount: "100", prizeCurrency: "USDT_BEP20" as const, drawRuleVersion: 2, status: "BORRADOR" as const,
  createdAt: new Date(), updatedAt: new Date(),
};

describe("ListReceivingWalletsUseCase", () => {
  it("lanza NotFoundException si el evento no pertenece a la campaña", async () => {
    const eventRepository = { findById: jest.fn().mockResolvedValue({ ...baseEvent, campaignId: "otra" }) } as unknown as EventRepository;
    const walletRepository = { listByEvent: jest.fn() } as unknown as EventReceivingWalletRepository;
    const useCase = new ListReceivingWalletsUseCase(eventRepository, walletRepository);

    await expect(useCase.execute("campaign-1", "event-1")).rejects.toThrow(NotFoundException);
  });

  it("devuelve el historial completo del evento", async () => {
    const eventRepository = { findById: jest.fn().mockResolvedValue(baseEvent) } as unknown as EventRepository;
    const wallets = [{ id: "w1" }, { id: "w2" }];
    const walletRepository = { listByEvent: jest.fn().mockResolvedValue(wallets) } as unknown as EventReceivingWalletRepository;
    const useCase = new ListReceivingWalletsUseCase(eventRepository, walletRepository);

    const result = await useCase.execute("campaign-1", "event-1");

    expect(result).toBe(wallets);
    expect(walletRepository.listByEvent).toHaveBeenCalledWith("event-1");
  });
});
