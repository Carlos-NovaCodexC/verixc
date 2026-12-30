import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";
import { NotificationPort } from "../../auth/domain/notification.port";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { UserRepository } from "../../users/domain/user.repository";
import { ActivateReceivingWalletUseCase } from "./activate-receiving-wallet.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 2,
  maxBuyersPerNumber: 1, numberPrice: 1, salesCutoffMinutes: 120, receivingWalletAddress: "0xaaa",
  lotteryName: null, prizeAmount: "100", prizeCurrency: "USDT_BEP20" as const, drawRuleVersion: 2, status: "ACTIVA" as const, createdAt: new Date(), updatedAt: new Date(),
};

const inactiveWallet = {
  id: "wallet-1", eventId: "event-1", address: "0x1111111111111111111111111111111111111111",
  label: null, isActive: false, createdByUserId: "admin-1", createdAt: new Date(), deactivatedAt: new Date(),
};

function makeDeps() {
  const eventRepository = { findById: jest.fn().mockResolvedValue(baseEvent) } as unknown as jest.Mocked<EventRepository>;
  const walletRepository = {
    findById: jest.fn().mockResolvedValue(inactiveWallet),
    activateExisting: jest.fn().mockResolvedValue({ ...inactiveWallet, isActive: true, deactivatedAt: null }),
  } as unknown as jest.Mocked<EventReceivingWalletRepository>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  const notificationPort = { sendSecurityAlert: jest.fn().mockResolvedValue(undefined) } as unknown as jest.Mocked<NotificationPort>;
  const userRepository = { findById: jest.fn().mockResolvedValue({ id: "admin-1", email: "admin@verixc.local" }) } as unknown as jest.Mocked<UserRepository>;
  return { eventRepository, walletRepository, recordAuditEvent, notificationPort, userRepository };
}

describe("ActivateReceivingWalletUseCase", () => {
  it("lanza NotFoundException si el evento no existe o pertenece a otra campaña", async () => {
    const deps = makeDeps();
    deps.eventRepository.findById.mockResolvedValue({ ...baseEvent, campaignId: "otra" });
    const useCase = new ActivateReceivingWalletUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent, deps.notificationPort, deps.userRepository);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", walletId: "wallet-1", actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(NotFoundException);
  });

  it("lanza NotFoundException si la wallet no existe o no pertenece al evento", async () => {
    const deps = makeDeps();
    deps.walletRepository.findById.mockResolvedValue(null);
    const useCase = new ActivateReceivingWalletUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent, deps.notificationPort, deps.userRepository);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", walletId: "no-existe", actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(NotFoundException);
  });

  it("no-op si la wallet ya está activa (sin auditoría ni notificación redundante)", async () => {
    const deps = makeDeps();
    deps.walletRepository.findById.mockResolvedValue({ ...inactiveWallet, isActive: true, deactivatedAt: null });
    const useCase = new ActivateReceivingWalletUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent, deps.notificationPort, deps.userRepository);

    const result = await useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", walletId: "wallet-1", actorUserId: "admin-1", ip: null, userAgent: null,
    });

    expect(result.isActive).toBe(true);
    expect(deps.walletRepository.activateExisting).not.toHaveBeenCalled();
    expect(deps.recordAuditEvent.execute).not.toHaveBeenCalled();
  });

  it("éxito: reactiva la wallet, audita EVENT_RECEIVING_WALLET_CHANGED, notifica", async () => {
    const deps = makeDeps();
    const useCase = new ActivateReceivingWalletUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent, deps.notificationPort, deps.userRepository);

    const result = await useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", walletId: "wallet-1", actorUserId: "admin-1", ip: "127.0.0.1", userAgent: "test",
    });

    expect(result.isActive).toBe(true);
    expect(deps.walletRepository.activateExisting).toHaveBeenCalledWith("wallet-1", "event-1");
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      action: "EVENT_RECEIVING_WALLET_CHANGED", entityId: "event-1",
      metadata: expect.objectContaining({ previousAddress: "0xaaa", newAddress: inactiveWallet.address, reactivatedWalletId: "wallet-1" }),
    }));
    expect(deps.notificationPort.sendSecurityAlert).toHaveBeenCalled();
  });
});
