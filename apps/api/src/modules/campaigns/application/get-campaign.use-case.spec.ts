import { NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../domain/campaign.repository";
import { GetCampaignUseCase } from "./get-campaign.use-case";

describe("GetCampaignUseCase", () => {
  it("devuelve la campaña si existe", async () => {
    const campaign = {
      id: "c1", name: "x", description: "x", imageUrl: null, status: "BORRADOR" as const,
      currency: "USDT_BEP20" as const, rules: "x", createdAt: new Date(), updatedAt: new Date(),
    };
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue(campaign),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;

    const useCase = new GetCampaignUseCase(campaignRepository);
    expect(await useCase.execute("c1")).toBe(campaign);
  });

  it("lanza NotFoundException si no existe", async () => {
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue(null),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;

    const useCase = new GetCampaignUseCase(campaignRepository);
    await expect(useCase.execute("no-existe")).rejects.toThrow(NotFoundException);
  });
});
