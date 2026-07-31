import { RecentWinnersRepository } from "../domain/recent-winners.repository";
import { ListRecentWinnersUseCase } from "./list-recent-winners.use-case";

describe("ListRecentWinnersUseCase", () => {
  it("pide al repositorio como máximo 10 ganadores y mapea las fechas a ISO", async () => {
    const repository = {
      listRecent: jest.fn().mockResolvedValue([
        {
          eventDrawWinnerId: "w1", campaignId: "c1", campaignName: "Campaña X", eventId: "e1", eventName: "Evento X",
          prizeDescription: "100 USDT", publicName: "Ana Pérez", numbers: [7], createdAt: new Date("2026-11-01T00:00:00.000Z"),
          delivery: { destinationWallet: "0xabc", deliveryTxHash: "0xdef", deliveredAt: new Date("2026-11-02T00:00:00.000Z") },
        },
      ]),
    } as unknown as jest.Mocked<RecentWinnersRepository>;
    const useCase = new ListRecentWinnersUseCase(repository);

    const result = await useCase.execute();

    expect(repository.listRecent).toHaveBeenCalledWith(10);
    expect(result).toEqual([
      {
        eventDrawWinnerId: "w1", campaignId: "c1", campaignName: "Campaña X", eventId: "e1", eventName: "Evento X",
        prizeDescription: "100 USDT", publicName: "Ana Pérez", numbers: [7], createdAt: "2026-11-01T00:00:00.000Z",
        delivery: { destinationWallet: "0xabc", deliveryTxHash: "0xdef", deliveredAt: "2026-11-02T00:00:00.000Z" },
      },
    ]);
  });

  it("mapea delivery null cuando el premio aún no se entregó", async () => {
    const repository = {
      listRecent: jest.fn().mockResolvedValue([
        {
          eventDrawWinnerId: "w2", campaignId: "c1", campaignName: "Campaña X", eventId: "e1", eventName: "Evento X",
          prizeDescription: "100 USDT", publicName: "Beto Gómez", numbers: [3], createdAt: new Date("2026-11-01T00:00:00.000Z"),
          delivery: null,
        },
      ]),
    } as unknown as jest.Mocked<RecentWinnersRepository>;
    const useCase = new ListRecentWinnersUseCase(repository);

    const result = await useCase.execute();

    expect(result[0].delivery).toBeNull();
  });
});
