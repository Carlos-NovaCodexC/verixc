import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { GetActiveEventUseCase } from "./get-active-event.use-case";

const activeEvent = {
  id: "e1", campaignId: "c1", name: "x", prizeDescription: "x", eventDate: new Date(),
  selectionMethod: "BLOCKCHAIN" as const, digitCount: 3, maxBuyersPerNumber: 1, numberPrice: 2,
  salesCutoffMinutes: 120, status: "ACTIVA" as const, createdAt: new Date(), updatedAt: new Date(),
};

describe("GetActiveEventUseCase", () => {
  it("devuelve el evento si está ACTIVA", async () => {
    const eventRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue(activeEvent),
      listByCampaign: jest.fn(), update: jest.fn(), findDueForBlockchainDraw: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<EventRepository>;

    const useCase = new GetActiveEventUseCase(eventRepository);
    expect(await useCase.execute("e1")).toBe(activeEvent);
  });

  it("devuelve el evento si está FINALIZADA (auditoría pública permanente)", async () => {
    const eventRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...activeEvent, status: "FINALIZADA" }),
      listByCampaign: jest.fn(), update: jest.fn(), findDueForBlockchainDraw: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<EventRepository>;

    const useCase = new GetActiveEventUseCase(eventRepository);
    const result = await useCase.execute("e1");

    expect(result.status).toBe("FINALIZADA");
  });

  it("lanza NotFoundException si no existe o está BORRADOR", async () => {
    const eventRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...activeEvent, status: "BORRADOR" }),
      listByCampaign: jest.fn(), update: jest.fn(), findDueForBlockchainDraw: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<EventRepository>;

    const useCase = new GetActiveEventUseCase(eventRepository);
    await expect(useCase.execute("e1")).rejects.toThrow(NotFoundException);
  });

  it("lanza NotFoundException si está CANCELADA", async () => {
    const eventRepository = {
      create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...activeEvent, status: "CANCELADA" }),
      listByCampaign: jest.fn(), update: jest.fn(), findDueForBlockchainDraw: jest.fn(), delete: jest.fn(),
    } as jest.Mocked<EventRepository>;

    const useCase = new GetActiveEventUseCase(eventRepository);
    await expect(useCase.execute("e1")).rejects.toThrow(NotFoundException);
  });
});
