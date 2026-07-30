import { ConflictException, NotFoundException } from "@nestjs/common";
import { EventRepository } from "../domain/event.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { DeleteEventUseCase } from "./delete-event.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 3,
  maxBuyersPerNumber: 5, createdAt: new Date(), updatedAt: new Date(),
};

function makeRepository(overrides: Partial<jest.Mocked<EventRepository>> = {}): jest.Mocked<EventRepository> {
  return {
    create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...baseEvent, status: "BORRADOR" }),
    listByCampaign: jest.fn(), update: jest.fn(), updateReceivingWalletAddress: jest.fn(), delete: jest.fn(), ...overrides,
  };
}

describe("DeleteEventUseCase", () => {
  it("elimina un evento BORRADOR y registra auditoría", async () => {
    const eventRepository = makeRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new DeleteEventUseCase(eventRepository, recordAuditEvent);

    await useCase.execute("campaign-1", "event-1", "super-admin-1");

    expect(eventRepository.delete).toHaveBeenCalledWith("event-1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "EVENT_DELETED", entityId: "event-1" }),
    );
  });

  it("rechaza con ConflictException si el evento no está en BORRADOR", async () => {
    const eventRepository = makeRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, status: "ACTIVA" }) });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new DeleteEventUseCase(eventRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", "actor-1")).rejects.toThrow(ConflictException);
    expect(eventRepository.delete).not.toHaveBeenCalled();
  });

  it("lanza NotFoundException si el evento pertenece a otra campaña", async () => {
    const eventRepository = makeRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, campaignId: "otra-campaña", status: "BORRADOR" }) });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new DeleteEventUseCase(eventRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", "actor-1")).rejects.toThrow(NotFoundException);
  });
});
