import { EventRepository } from "../../campaigns/domain/event.repository";
import { ListActiveEventsByCampaignUseCase } from "./list-active-events-by-campaign.use-case";

describe("ListActiveEventsByCampaignUseCase", () => {
  it("filtra solo los eventos ACTIVA de la campaña", async () => {
    const eventRepository = {
      create: jest.fn(), findById: jest.fn(), update: jest.fn(), delete: jest.fn(),
      listByCampaign: jest.fn().mockResolvedValue([
        { id: "e1", status: "ACTIVA" },
        { id: "e2", status: "BORRADOR" },
      ]),
    } as unknown as jest.Mocked<EventRepository>;

    const useCase = new ListActiveEventsByCampaignUseCase(eventRepository);
    const result = await useCase.execute("c1");

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("e1");
  });
});
