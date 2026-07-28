import { ConflictException, NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../domain/campaign.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { DeleteCampaignUseCase } from "./delete-campaign.use-case";

const baseCampaign = {
  id: "campaign-1", name: "x", description: "x", imageUrl: null,
  currency: "USDT_BEP20" as const, rules: "x", createdAt: new Date(), updatedAt: new Date(),
};

describe("DeleteCampaignUseCase", () => {
  it("elimina una campaña BORRADOR y registra auditoría", async () => {
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...baseCampaign, status: "BORRADOR" }),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new DeleteCampaignUseCase(campaignRepository, recordAuditEvent);
    await useCase.execute("campaign-1", "super-admin-1");

    expect(campaignRepository.delete).toHaveBeenCalledWith("campaign-1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CAMPAIGN_DELETED", entityId: "campaign-1" }),
    );
  });

  it("rechaza con ConflictException si la campaña no está en BORRADOR", async () => {
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...baseCampaign, status: "ACTIVA" }),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new DeleteCampaignUseCase(campaignRepository, recordAuditEvent);
    await expect(useCase.execute("campaign-1", "actor-1")).rejects.toThrow(ConflictException);
    expect(campaignRepository.delete).not.toHaveBeenCalled();
  });

  it("lanza NotFoundException si no existe", async () => {
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue(null),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new DeleteCampaignUseCase(campaignRepository, recordAuditEvent);
    await expect(useCase.execute("no-existe", "actor-1")).rejects.toThrow(NotFoundException);
  });
});
