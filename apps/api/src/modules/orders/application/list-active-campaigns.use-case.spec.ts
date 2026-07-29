import { CampaignRepository } from "../../campaigns/domain/campaign.repository";
import { ListActiveCampaignsUseCase } from "./list-active-campaigns.use-case";

describe("ListActiveCampaignsUseCase", () => {
  it("filtra solo las campañas ACTIVA", async () => {
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn(), update: jest.fn(), delete: jest.fn(),
      listWithEventCount: jest.fn().mockResolvedValue([
        { id: "c1", name: "Activa", status: "ACTIVA", currency: "USDT_BEP20", eventCount: 1 },
        { id: "c2", name: "Borrador", status: "BORRADOR", currency: "USDT_BEP20", eventCount: 0 },
      ]),
    } as jest.Mocked<CampaignRepository>;

    const useCase = new ListActiveCampaignsUseCase(campaignRepository);
    const result = await useCase.execute();

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("c1");
  });
});
