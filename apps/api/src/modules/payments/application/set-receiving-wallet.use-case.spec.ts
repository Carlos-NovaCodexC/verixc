import { BadRequestException, NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { UserRepository } from "../../users/domain/user.repository";
import { NotificationPort } from "../../auth/domain/notification.port";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { SetReceivingWalletUseCase } from "./set-receiving-wallet.use-case";

const VALID_ADDRESS = "0x55d398326f99059fF775485246999027B3197955";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "Evento X", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 2,
  maxBuyersPerNumber: 5, numberPrice: 2, salesCutoffMinutes: 120,
  receivingWalletAddress: null, lotteryName: null, status: "BORRADOR" as const, createdAt: new Date(), updatedAt: new Date(),
};

const baseActor = { id: "actor-1", email: "admin@verixc.local", passwordHash: "x", role: "SUPER_ADMIN" as const };

function makeDeps() {
  const eventRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent),
    listByCampaign: jest.fn(), update: jest.fn(),
    updateReceivingWalletAddress: jest.fn().mockResolvedValue({ ...baseEvent, receivingWalletAddress: VALID_ADDRESS }), findDueForBlockchainDraw: jest.fn(),
    delete: jest.fn(),
  } as jest.Mocked<EventRepository>;
  const userRepository = {
    create: jest.fn(), findByEmail: jest.fn(), findById: jest.fn().mockResolvedValue(baseActor),
    listByRole: jest.fn(), update: jest.fn(),
  } as jest.Mocked<UserRepository>;
  const notificationPort = { sendSecurityAlert: jest.fn() } as jest.Mocked<NotificationPort>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { eventRepository, userRepository, notificationPort, recordAuditEvent };
}

const validInput = {
  campaignId: "campaign-1", eventId: "event-1", receivingWalletAddress: VALID_ADDRESS,
  actorUserId: "actor-1", ip: "1.2.3.4", userAgent: "vitest",
};

describe("SetReceivingWalletUseCase", () => {
  it("lanza NotFoundException si el evento no existe o pertenece a otra campaña", async () => {
    const deps = makeDeps();
    deps.eventRepository.findById.mockResolvedValue({ ...baseEvent, campaignId: "otra-campaña" });
    const useCase = new SetReceivingWalletUseCase(deps.eventRepository, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);
    await expect(useCase.execute(validInput)).rejects.toThrow(NotFoundException);
  });

  it("lanza BadRequestException si la dirección no es una dirección BEP20 válida", async () => {
    const deps = makeDeps();
    const useCase = new SetReceivingWalletUseCase(deps.eventRepository, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);
    await expect(useCase.execute({ ...validInput, receivingWalletAddress: "no-es-una-direccion" })).rejects.toThrow(
      BadRequestException,
    );
    expect(deps.eventRepository.updateReceivingWalletAddress).not.toHaveBeenCalled();
  });

  it("actualiza la wallet, registra auditoría, y notifica al Super Admin — incluida la primera asignación", async () => {
    const deps = makeDeps();
    const useCase = new SetReceivingWalletUseCase(deps.eventRepository, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);

    const result = await useCase.execute(validInput);

    expect(result.receivingWalletAddress).toBe(VALID_ADDRESS);
    expect(deps.eventRepository.updateReceivingWalletAddress).toHaveBeenCalledWith("event-1", VALID_ADDRESS);
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: "actor-1", action: "EVENT_RECEIVING_WALLET_CHANGED", entityType: "Event", entityId: "event-1",
        metadata: { previousAddress: null, newAddress: VALID_ADDRESS },
      }),
    );
    expect(deps.notificationPort.sendSecurityAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "RECEIVING_WALLET_CHANGED", userEmail: "admin@verixc.local",
        eventId: "event-1", eventName: "Evento X", previousAddress: null, newAddress: VALID_ADDRESS,
      }),
    );
  });

  it("normaliza la dirección a su forma checksummed antes de guardar", async () => {
    const deps = makeDeps();
    const useCase = new SetReceivingWalletUseCase(deps.eventRepository, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);
    await useCase.execute({ ...validInput, receivingWalletAddress: VALID_ADDRESS.toLowerCase() });
    expect(deps.eventRepository.updateReceivingWalletAddress).toHaveBeenCalledWith("event-1", VALID_ADDRESS);
  });

  it("no falla la operación si el envío de la notificación falla (ya se guardó el cambio y la auditoría)", async () => {
    const deps = makeDeps();
    deps.notificationPort.sendSecurityAlert.mockRejectedValue(new Error("Resend API caída"));
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const useCase = new SetReceivingWalletUseCase(deps.eventRepository, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);

    const result = await useCase.execute(validInput);

    expect(result.receivingWalletAddress).toBe(VALID_ADDRESS);
    expect(deps.eventRepository.updateReceivingWalletAddress).toHaveBeenCalledWith("event-1", VALID_ADDRESS);
    expect(deps.recordAuditEvent.execute).toHaveBeenCalled();
    consoleErrorSpy.mockRestore();
  });
});
