import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { UpdateReceivingWalletLabelUseCase } from "./update-receiving-wallet-label.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x", eventDate: new Date(),
  selectionMethod: "BLOCKCHAIN" as const, digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1,
  salesCutoffMinutes: 120, receivingWalletAddress: null, lotteryName: null, prizeAmount: "100", prizeCurrency: "USDT_BEP20" as const, drawRuleVersion: 2, status: "BORRADOR" as const,
  createdAt: new Date(), updatedAt: new Date(),
};
const baseWallet = {
  id: "wallet-1", eventId: "event-1", address: "0x1111111111111111111111111111111111111111",
  label: "Original", isActive: true, createdByUserId: "admin-1", createdAt: new Date(), deactivatedAt: null,
};

function makeDeps() {
  const eventRepository = { findById: jest.fn().mockResolvedValue(baseEvent) } as unknown as jest.Mocked<EventRepository>;
  const walletRepository = {
    findById: jest.fn().mockResolvedValue(baseWallet),
    updateLabel: jest.fn().mockResolvedValue({ ...baseWallet, label: "Corregido" }),
  } as unknown as jest.Mocked<EventReceivingWalletRepository>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { eventRepository, walletRepository, recordAuditEvent };
}

describe("UpdateReceivingWalletLabelUseCase", () => {
  it("lanza NotFoundException si la wallet no pertenece al evento/campaña", async () => {
    const deps = makeDeps();
    deps.walletRepository.findById.mockResolvedValue({ ...baseWallet, eventId: "otro-evento" });
    const useCase = new UpdateReceivingWalletLabelUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", walletId: "wallet-1", label: "Corregido", actorUserId: "admin-1",
    })).rejects.toThrow(NotFoundException);
  });

  it("éxito: actualiza el label y audita EVENT_RECEIVING_WALLET_LABEL_UPDATED", async () => {
    const deps = makeDeps();
    const useCase = new UpdateReceivingWalletLabelUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent);

    const result = await useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", walletId: "wallet-1", label: "Corregido", actorUserId: "admin-1",
    });

    expect(result.label).toBe("Corregido");
    expect(deps.walletRepository.updateLabel).toHaveBeenCalledWith("wallet-1", "Corregido");
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      action: "EVENT_RECEIVING_WALLET_LABEL_UPDATED", entityType: "Event", entityId: "event-1",
    }));
  });
});
