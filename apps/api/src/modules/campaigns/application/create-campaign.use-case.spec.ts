import { CampaignRepository } from "../domain/campaign.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { CreateCampaignUseCase } from "./create-campaign.use-case";

describe("CreateCampaignUseCase", () => {
  it("crea la campaña y registra el evento de auditoría", async () => {
    const campaignRepository: jest.Mocked<CampaignRepository> = {
      create: jest.fn().mockResolvedValue({
        id: "campaign-1",
        name: "Festival Cripto",
        description: "desc",
        imageUrl: null,
        status: "BORRADOR",
        currency: "USDT_BEP20",
        rules: "reglas",
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      findById: jest.fn(),
      listWithEventCount: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    };
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new CreateCampaignUseCase(campaignRepository, recordAuditEvent);
    const result = await useCase.execute(
      { name: "Festival Cripto", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
      "super-admin-1",
    );

    expect(result.id).toBe("campaign-1");
    expect(campaignRepository.create).toHaveBeenCalledWith({
      name: "Festival Cripto",
      description: "desc",
      currency: "USDT_BEP20",
      rules: "reglas",
    });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CAMPAIGN_CREATED", actorUserId: "super-admin-1", entityId: "campaign-1" }),
    );
  });
});
