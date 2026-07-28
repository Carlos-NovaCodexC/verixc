import { NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../domain/campaign.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { UpdateCampaignUseCase } from "./update-campaign.use-case";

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

describe("UpdateCampaignUseCase", () => {
  it("actualiza la campaña y registra auditoría", async () => {
    const existing = {
      id: "campaign-1",
      name: "old",
      description: "old",
      imageUrl: null,
      status: "BORRADOR" as const,
      currency: "USDT_BEP20" as const,
      rules: "old",
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const campaignRepository = makeRepository({
      findById: jest.fn().mockResolvedValue(existing),
      update: jest.fn().mockResolvedValue({ ...existing, name: "nuevo" }),
    });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new UpdateCampaignUseCase(campaignRepository, recordAuditEvent);
    const result = await useCase.execute(
      "campaign-1",
      { name: "nuevo", description: "old", currency: "USDT_BEP20", rules: "old" },
      "super-admin-1",
    );

    expect(result.name).toBe("nuevo");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CAMPAIGN_UPDATED", entityId: "campaign-1" }),
    );
  });

  it("lanza NotFoundException si la campaña no existe", async () => {
    const campaignRepository = makeRepository({ findById: jest.fn().mockResolvedValue(null) });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateCampaignUseCase(campaignRepository, recordAuditEvent);

    await expect(
      useCase.execute("no-existe", { name: "x", description: "x", currency: "USDT_BEP20", rules: "x" }, "actor-1"),
    ).rejects.toThrow(NotFoundException);
  });
});
