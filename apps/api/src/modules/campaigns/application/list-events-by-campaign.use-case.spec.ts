import { NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../domain/campaign.repository";
import { EventRepository } from "../domain/event.repository";
import { ListEventsByCampaignUseCase } from "./list-events-by-campaign.use-case";

const baseCampaign = {
  id: "campaign-1", name: "x", description: "x", imageUrl: null, status: "BORRADOR" as const,
  currency: "USDT_BEP20" as const, rules: "x", createdAt: new Date(), updatedAt: new Date(),
};

describe("ListEventsByCampaignUseCase", () => {
  it("lista los eventos si la campaña existe", async () => {
    const events = [{ id: "e1" }] as never[];
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue(baseCampaign),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;
    const eventRepository = {
      create: jest.fn(), findById: jest.fn(), listByCampaign: jest.fn().mockResolvedValue(events),
      update: jest.fn(), updateReceivingWalletAddress: jest.fn(), findDueForBlockchainDraw: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<EventRepository>;

    const useCase = new ListEventsByCampaignUseCase(eventRepository, campaignRepository);
    expect(await useCase.execute("campaign-1")).toBe(events);
  });

  it("lanza NotFoundException si la campaña no existe", async () => {
    const campaignRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue(null),
      listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<CampaignRepository>;
    const eventRepository = {
      create: jest.fn(), findById: jest.fn(), listByCampaign: jest.fn(),
      update: jest.fn(), updateReceivingWalletAddress: jest.fn(), findDueForBlockchainDraw: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<EventRepository>;

    const useCase = new ListEventsByCampaignUseCase(eventRepository, campaignRepository);
    await expect(useCase.execute("no-existe")).rejects.toThrow(NotFoundException);
  });
});
