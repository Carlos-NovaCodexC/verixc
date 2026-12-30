import { NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../domain/campaign.repository";
import { EventRepository } from "../domain/event.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { CreateEventUseCase } from "./create-event.use-case";

const baseCampaign = {
  id: "campaign-1", name: "x", description: "x", imageUrl: null, status: "BORRADOR" as const,
  currency: "USDT_BEP20" as const, rules: "x", createdAt: new Date(), updatedAt: new Date(),
};

function makeDeps() {
  const campaignRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseCampaign),
    listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
  } as jest.Mocked<CampaignRepository>;
  const eventRepository: jest.Mocked<EventRepository> = {
    create: jest.fn().mockImplementation(async (input) => ({
      id: "event-1", ...input, status: "BORRADOR", createdAt: new Date(), updatedAt: new Date(),
    })),
    findById: jest.fn(), listByCampaign: jest.fn(), update: jest.fn(), findDueForBlockchainDraw: jest.fn(), delete: jest.fn(),
  };
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { campaignRepository, eventRepository, recordAuditEvent };
}

const validInput = {
  campaignId: "campaign-1",
  name: "Evento 1",
  prizeDescription: "100 USDT",
  eventDate: new Date("2026-12-01T20:00:00Z"),
  selectionMethod: "BLOCKCHAIN" as const,
  digitCount: 3,
  maxBuyersPerNumber: 5,
  numberPrice: 2,
  salesCutoffMinutes: 120,
  lotteryName: null, prizeAmount: "100", prizeCurrency: "USDT_BEP20" as const,
};

describe("CreateEventUseCase", () => {
  it("crea el evento y registra auditoría", async () => {
    const { campaignRepository, eventRepository, recordAuditEvent } = makeDeps();
    const useCase = new CreateEventUseCase(eventRepository, campaignRepository, recordAuditEvent);

    const result = await useCase.execute(validInput, "super-admin-1");

    expect(result.id).toBe("event-1");
    // Los eventos nuevos nacen con la regla de sorteo A+B (versión 2).
    expect(eventRepository.create).toHaveBeenCalledWith({ ...validInput, drawRuleVersion: 2 });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "EVENT_CREATED", entityId: "event-1" }),
    );
  });

  it("lanza NotFoundException si la campaña padre no existe", async () => {
    const { campaignRepository, eventRepository, recordAuditEvent } = makeDeps();
    campaignRepository.findById.mockResolvedValue(null);
    const useCase = new CreateEventUseCase(eventRepository, campaignRepository, recordAuditEvent);

    await expect(useCase.execute(validInput, "actor-1")).rejects.toThrow(NotFoundException);
  });

  it("propaga el error de dominio si digitCount es inválido", async () => {
    const { campaignRepository, eventRepository, recordAuditEvent } = makeDeps();
    const useCase = new CreateEventUseCase(eventRepository, campaignRepository, recordAuditEvent);

    await expect(useCase.execute({ ...validInput, digitCount: 5 }, "actor-1")).rejects.toThrow(
      "digitCount debe ser 2, 3 o 4",
    );
  });

  it("rechaza un cierre de ventas menor a 60 min antes del sorteo", async () => {
    const { campaignRepository, eventRepository, recordAuditEvent } = makeDeps();
    const useCase = new CreateEventUseCase(eventRepository, campaignRepository, recordAuditEvent);
    await expect(useCase.execute({ ...validInput, salesCutoffMinutes: 59 }, "actor-1")).rejects.toThrow("al menos 60");
    expect(eventRepository.create).not.toHaveBeenCalled();
  });

  it("persiste lotteryName cuando se provee", async () => {
    const { campaignRepository, eventRepository, recordAuditEvent } = makeDeps();
    const useCase = new CreateEventUseCase(eventRepository, campaignRepository, recordAuditEvent);

    await useCase.execute({ ...validInput, selectionMethod: "LOTTERY", lotteryName: "Lotería Nacional" }, "super-admin-1");

    expect(eventRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ lotteryName: "Lotería Nacional" }),
    );
  });
});
