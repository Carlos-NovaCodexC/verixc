import { BadRequestException, NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";
import { NotificationPort } from "../../auth/domain/notification.port";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { UserRepository } from "../../users/domain/user.repository";
import { AddReceivingWalletUseCase } from "./add-receiving-wallet.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 2,
  maxBuyersPerNumber: 1, numberPrice: 1, salesCutoffMinutes: 120, receivingWalletAddress: null,
  lotteryName: null, prizeAmount: "100", prizeCurrency: "USDT_BEP20" as const, drawRuleVersion: 2, status: "BORRADOR" as const, createdAt: new Date(), updatedAt: new Date(),
};

const baseWallet = {
  id: "wallet-1", eventId: "event-1", address: "0x1111111111111111111111111111111111111111",
  label: null, isActive: true, createdByUserId: "admin-1", createdAt: new Date(), deactivatedAt: null,
};

function makeDeps() {
  const eventRepository = { findById: jest.fn().mockResolvedValue(baseEvent) } as unknown as jest.Mocked<EventRepository>;
  const walletRepository = { addAndActivate: jest.fn().mockResolvedValue(baseWallet) } as unknown as jest.Mocked<EventReceivingWalletRepository>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  const notificationPort = { sendSecurityAlert: jest.fn().mockResolvedValue(undefined) } as unknown as jest.Mocked<NotificationPort>;
  const userRepository = { findById: jest.fn().mockResolvedValue({ id: "admin-1", email: "admin@verixc.local" }) } as unknown as jest.Mocked<UserRepository>;
  return { eventRepository, walletRepository, recordAuditEvent, notificationPort, userRepository };
}

describe("AddReceivingWalletUseCase", () => {
  it("lanza NotFoundException si el evento no existe o pertenece a otra campaña", async () => {
    const deps = makeDeps();
    deps.eventRepository.findById.mockResolvedValue({ ...baseEvent, campaignId: "otra-campaña" });
    const useCase = new AddReceivingWalletUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent, deps.notificationPort, deps.userRepository);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", address: baseWallet.address, label: null,
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(NotFoundException);
  });

  it("lanza BadRequestException si la dirección no es válida", async () => {
    const deps = makeDeps();
    const useCase = new AddReceivingWalletUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent, deps.notificationPort, deps.userRepository);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", address: "no-es-una-wallet", label: null,
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(BadRequestException);
    expect(deps.walletRepository.addAndActivate).not.toHaveBeenCalled();
  });

  it("éxito: agrega la wallet, audita EVENT_RECEIVING_WALLET_CHANGED, y notifica la alerta de seguridad", async () => {
    const deps = makeDeps();
    const useCase = new AddReceivingWalletUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent, deps.notificationPort, deps.userRepository);

    const result = await useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", address: baseWallet.address, label: "Principal",
      actorUserId: "admin-1", ip: "127.0.0.1", userAgent: "test",
    });

    expect(result).toEqual(baseWallet);
    expect(deps.walletRepository.addAndActivate).toHaveBeenCalledWith({
      eventId: "event-1", address: baseWallet.address, label: "Principal", createdByUserId: "admin-1",
    });
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      action: "EVENT_RECEIVING_WALLET_CHANGED", entityType: "Event", entityId: "event-1",
      metadata: expect.objectContaining({ previousAddress: null, newAddress: baseWallet.address, newWalletId: "wallet-1" }),
    }));
    expect(deps.notificationPort.sendSecurityAlert).toHaveBeenCalledWith(expect.objectContaining({
      type: "RECEIVING_WALLET_CHANGED", userEmail: "admin@verixc.local", newAddress: baseWallet.address,
    }));
  });

  it("una falla al notificar no rompe el caso de uso (fire-and-forget, mismo patrón ya establecido)", async () => {
    const deps = makeDeps();
    deps.notificationPort.sendSecurityAlert.mockRejectedValue(new Error("SMTP caído"));
    const useCase = new AddReceivingWalletUseCase(deps.eventRepository, deps.walletRepository, deps.recordAuditEvent, deps.notificationPort, deps.userRepository);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", address: baseWallet.address, label: null,
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).resolves.toEqual(baseWallet);
  });
});
