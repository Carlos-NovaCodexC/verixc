import { NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../../campaigns/domain/campaign.repository";
import { GetActiveCampaignUseCase } from "./get-active-campaign.use-case";

const activeCampaign = {
  id: "c1", name: "x", description: "x", imageUrl: null, status: "ACTIVA" as const,
  currency: "USDT_BEP20" as const, rules: "x", createdAt: new Date(), updatedAt: new Date(),
};

describe("GetActiveCampaignUseCase", () => {
  it("devuelve la campaña si está ACTIVA", async () => {
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue(activeCampaign),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;

    const useCase = new GetActiveCampaignUseCase(campaignRepository);
    expect(await useCase.execute("c1")).toBe(activeCampaign);
  });

  it("lanza NotFoundException si no existe o no está ACTIVA", async () => {
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...activeCampaign, status: "BORRADOR" }),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;

    const useCase = new GetActiveCampaignUseCase(campaignRepository);
    await expect(useCase.execute("c1")).rejects.toThrow(NotFoundException);
  });
});
