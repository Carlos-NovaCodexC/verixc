import { EventRepository } from "../../campaigns/domain/event.repository";
import { ListActiveEventsByCampaignUseCase } from "./list-active-events-by-campaign.use-case";

describe("ListActiveEventsByCampaignUseCase", () => {
  it("incluye eventos ACTIVA y FINALIZADA (auditoría pública permanente), excluye BORRADOR y CANCELADA", async () => {
    const eventRepository = {
      create: jest.fn(), findById: jest.fn(), update: jest.fn(), delete: jest.fn(),
      listByCampaign: jest.fn().mockResolvedValue([
        { id: "e1", status: "ACTIVA" },
        { id: "e2", status: "BORRADOR" },
        { id: "e3", status: "FINALIZADA" },
        { id: "e4", status: "CANCELADA" },
      ]),
    } as unknown as jest.Mocked<EventRepository>;

    const useCase = new ListActiveEventsByCampaignUseCase(eventRepository);
    const result = await useCase.execute("c1");

    expect(result.map((e) => e.id).sort()).toEqual(["e1", "e3"]);
  });
});
