import { CampaignRepository } from "../domain/campaign.repository";
import { ListCampaignsUseCase } from "./list-campaigns.use-case";

describe("ListCampaignsUseCase", () => {
  it("delega en el repositorio", async () => {
    const summaries = [{ id: "c1", name: "x", status: "BORRADOR" as const, currency: "USDT_BEP20" as const, eventCount: 2 }];
    const campaignRepository = {
      create: jest.fn(),
      findById: jest.fn(),
      listWithEventCount: jest.fn().mockResolvedValue(summaries),
      update: jest.fn(),
      delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;

    const useCase = new ListCampaignsUseCase(campaignRepository);
    expect(await useCase.execute()).toBe(summaries);
  });
});
