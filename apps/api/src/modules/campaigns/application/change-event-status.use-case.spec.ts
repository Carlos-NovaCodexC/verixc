import { ConflictException, NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../domain/campaign.repository";
import { EventRepository } from "../domain/event.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { ChangeEventStatusUseCase } from "./change-event-status.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 3,
  maxBuyersPerNumber: 5, numberPrice: 2, salesCutoffMinutes: 120,
  receivingWalletAddress: "0xWallet0000000000000000000000000000000", lotteryName: null, prizeAmount: "100", prizeCurrency: "USDT_BEP20" as const, drawRuleVersion: 2,
  createdAt: new Date(), updatedAt: new Date(),
};

const baseCampaign = {
  id: "campaign-1", name: "x", description: "x", imageUrl: null,
  currency: "USDT_BEP20" as const, rules: "x", createdAt: new Date(), updatedAt: new Date(),
};

function makeDeps() {
  const eventRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...baseEvent, status: "BORRADOR" }),
    listByCampaign: jest.fn(), update: jest.fn().mockResolvedValue({ ...baseEvent, status: "ACTIVA" }), findDueForBlockchainDraw: jest.fn(), delete: jest.fn(),
  } as jest.Mocked<EventRepository>;
  const campaignRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...baseCampaign, status: "ACTIVA" }),
    listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
  } as jest.Mocked<CampaignRepository>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { eventRepository, campaignRepository, recordAuditEvent };
}

describe("ChangeEventStatusUseCase", () => {
  it("activa el evento cuando la campaña padre ya está ACTIVA", async () => {
    const { eventRepository, campaignRepository, recordAuditEvent } = makeDeps();
    const useCase = new ChangeEventStatusUseCase(eventRepository, campaignRepository, recordAuditEvent);

    const result = await useCase.execute("campaign-1", "event-1", "ACTIVA", "super-admin-1");

    expect(result.status).toBe("ACTIVA");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "EVENT_STATUS_CHANGED", metadata: { from: "BORRADOR", to: "ACTIVA" } }),
    );
  });

  it("rechaza activar el evento si la campaña padre no está ACTIVA", async () => {
    const { eventRepository, campaignRepository, recordAuditEvent } = makeDeps();
    campaignRepository.findById.mockResolvedValue({ ...baseCampaign, status: "BORRADOR" });
    const useCase = new ChangeEventStatusUseCase(eventRepository, campaignRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", "ACTIVA", "actor-1")).rejects.toThrow(ConflictException);
    expect(eventRepository.update).not.toHaveBeenCalled();
  });

  it("rechaza una transición de estado inválida sin consultar la campaña padre", async () => {
    const { eventRepository, campaignRepository, recordAuditEvent } = makeDeps();
    const useCase = new ChangeEventStatusUseCase(eventRepository, campaignRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", "FINALIZADA", "actor-1")).rejects.toThrow(ConflictException);
    expect(campaignRepository.findById).not.toHaveBeenCalled();
  });

  it("lanza NotFoundException si el evento no pertenece a la campaña indicada", async () => {
    const { eventRepository, campaignRepository, recordAuditEvent } = makeDeps();
    eventRepository.findById.mockResolvedValue({ ...baseEvent, campaignId: "otra-campaña", status: "BORRADOR" });
    const useCase = new ChangeEventStatusUseCase(eventRepository, campaignRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", "ACTIVA", "actor-1")).rejects.toThrow(NotFoundException);
  });

  it("lanza ConflictException al intentar activar un evento sin wallet receptora configurada", async () => {
    const { eventRepository, campaignRepository, recordAuditEvent } = makeDeps();
    eventRepository.findById.mockResolvedValue({ ...baseEvent, status: "BORRADOR", receivingWalletAddress: null });
    const useCase = new ChangeEventStatusUseCase(eventRepository, campaignRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", "ACTIVA", "actor-1")).rejects.toThrow(
      "el evento debe tener una wallet receptora configurada para activarse",
    );
  });
});
