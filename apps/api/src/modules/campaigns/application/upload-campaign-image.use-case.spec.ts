import { NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { CampaignRepository } from "../domain/campaign.repository";
import { LocalImageStorageService } from "../infrastructure/local-image-storage.service";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { UploadCampaignImageUseCase } from "./upload-campaign-image.use-case";

const baseCampaign = {
  id: "campaign-1", name: "x", description: "x", imageUrl: null, status: "BORRADOR" as const,
  currency: "USDT_BEP20" as const, rules: "x", createdAt: new Date(), updatedAt: new Date(),
};

function makeDeps() {
  const campaignRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseCampaign),
    listWithEventCount: jest.fn(), update: jest.fn().mockResolvedValue({ ...baseCampaign, imageUrl: "/uploads/campaigns/campaign-1/x.webp" }),
    delete: jest.fn(),
  } as jest.Mocked<CampaignRepository>;
  const imageStorage = { saveCampaignImage: jest.fn().mockResolvedValue("/uploads/campaigns/campaign-1/x.webp") } as unknown as LocalImageStorageService;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { campaignRepository, imageStorage, recordAuditEvent };
}

describe("UploadCampaignImageUseCase", () => {
  it("guarda la imagen, actualiza imageUrl y registra auditoría", async () => {
    const { campaignRepository, imageStorage, recordAuditEvent } = makeDeps();
    const useCase = new UploadCampaignImageUseCase(campaignRepository, imageStorage, recordAuditEvent);

    const result = await useCase.execute("campaign-1", Buffer.from("fake-image-bytes"), "super-admin-1");

    expect(result.imageUrl).toBe("/uploads/campaigns/campaign-1/x.webp");
    expect(campaignRepository.update).toHaveBeenCalledWith("campaign-1", { imageUrl: "/uploads/campaigns/campaign-1/x.webp" });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "CAMPAIGN_IMAGE_UPDATED", entityId: "campaign-1" }),
    );
  });

  it("lanza NotFoundException si la campaña no existe", async () => {
    const { campaignRepository, imageStorage, recordAuditEvent } = makeDeps();
    campaignRepository.findById.mockResolvedValue(null);
    const useCase = new UploadCampaignImageUseCase(campaignRepository, imageStorage, recordAuditEvent);

    await expect(useCase.execute("no-existe", Buffer.from("x"), "actor-1")).rejects.toThrow(NotFoundException);
  });

  it("lanza PayloadTooLargeException si el buffer supera 2MB, sin llegar a llamar a LocalImageStorageService", async () => {
    const { campaignRepository, imageStorage, recordAuditEvent } = makeDeps();
    const useCase = new UploadCampaignImageUseCase(campaignRepository, imageStorage, recordAuditEvent);
    const oversized = Buffer.alloc(2 * 1024 * 1024 + 1);

    await expect(useCase.execute("campaign-1", oversized, "actor-1")).rejects.toThrow(PayloadTooLargeException);
    expect(imageStorage.saveCampaignImage).not.toHaveBeenCalled();
  });
});
