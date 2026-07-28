import { ConflictException, NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../domain/campaign.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { ChangeCampaignStatusUseCase } from "./change-campaign-status.use-case";

function makeRepository(overrides: Partial<jest.Mocked<CampaignRepository>> = {}): jest.Mocked<CampaignRepository> {
  return {
    create: jest.fn(),
    findById: jest.fn(),
    listWithEventCount: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    ...overrides,
  };
}

const baseCampaign = {
  id: "campaign-1",
  name: "x",
  description: "x",
  imageUrl: null,
  currency: "USDT_BEP20" as const,
  rules: "x",
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("ChangeCampaignStatusUseCase", () => {
  it("permite una transición válida y registra auditoría con from/to", async () => {
    const campaignRepository = makeRepository({
      findById: jest.fn().mockResolvedValue({ ...baseCampaign, status: "BORRADOR" }),
      update: jest.fn().mockResolvedValue({ ...baseCampaign, status: "ACTIVA" }),
    });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new ChangeCampaignStatusUseCase(campaignRepository, recordAuditEvent);
    const result = await useCase.execute("campaign-1", "ACTIVA", "super-admin-1");

    expect(result.status).toBe("ACTIVA");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "CAMPAIGN_STATUS_CHANGED",
        metadata: { from: "BORRADOR", to: "ACTIVA" },
      }),
    );
  });

  it("rechaza una transición inválida con ConflictException", async () => {
    const campaignRepository = makeRepository({
      findById: jest.fn().mockResolvedValue({ ...baseCampaign, status: "BORRADOR" }),
    });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new ChangeCampaignStatusUseCase(campaignRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "FINALIZADA", "actor-1")).rejects.toThrow(ConflictException);
  });

  it("lanza NotFoundException si la campaña no existe", async () => {
    const campaignRepository = makeRepository({ findById: jest.fn().mockResolvedValue(null) });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new ChangeCampaignStatusUseCase(campaignRepository, recordAuditEvent);

    await expect(useCase.execute("no-existe", "ACTIVA", "actor-1")).rejects.toThrow(NotFoundException);
  });
});
