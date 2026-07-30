import { NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { OrderRepository } from "../domain/order.repository";
import { GetAvailableNumbersUseCase } from "./get-available-numbers.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 2,
  maxBuyersPerNumber: 2, numberPrice: 2, salesCutoffMinutes: 120,
  status: "ACTIVA" as const, createdAt: new Date(), updatedAt: new Date(),
};

function makeDeps(numbersRows: { number: number; orderStatus: string; orderExpiresAt: Date }[]) {
  const eventRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent),
    listByCampaign: jest.fn(), update: jest.fn(), updateReceivingWalletAddress: jest.fn(), findDueForBlockchainDraw: jest.fn(), delete: jest.fn(),
  } as jest.Mocked<EventRepository>;
  const orderRepository = {
    reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn(), listByEvent: jest.fn(),
    updateStatus: jest.fn(), findExpiredReserved: jest.fn(),
    listNumbersByEvent: jest.fn().mockResolvedValue(numbersRows),
  } as unknown as jest.Mocked<OrderRepository>;
  return { eventRepository, orderRepository };
}

describe("GetAvailableNumbersUseCase", () => {
  it("devuelve el conteo de filas activas de un número (aunque no haya alcanzado maxBuyersPerNumber)", async () => {
    const { eventRepository, orderRepository } = makeDeps([
      { number: 10, orderStatus: "RESERVADA", orderExpiresAt: new Date(Date.now() + 60_000) },
    ]);
    const useCase = new GetAvailableNumbersUseCase(orderRepository, eventRepository);
    expect(await useCase.execute("event-1")).toEqual([{ number: 10, count: 1 }]);
  });

  it("suma varias filas activas del mismo número en un solo conteo", async () => {
    const { eventRepository, orderRepository } = makeDeps([
      { number: 10, orderStatus: "RESERVADA", orderExpiresAt: new Date(Date.now() + 60_000) },
      { number: 10, orderStatus: "RESERVADA", orderExpiresAt: new Date(Date.now() + 60_000) },
    ]);
    const useCase = new GetAvailableNumbersUseCase(orderRepository, eventRepository);
    expect(await useCase.execute("event-1")).toEqual([{ number: 10, count: 2 }]);
  });

  it("no incluye un número cuya única reserva ya venció", async () => {
    const { eventRepository, orderRepository } = makeDeps([
      { number: 20, orderStatus: "RESERVADA", orderExpiresAt: new Date(Date.now() - 60_000) },
    ]);
    const useCase = new GetAvailableNumbersUseCase(orderRepository, eventRepository);
    expect(await useCase.execute("event-1")).toEqual([]);
  });

  it("no incluye un número cuyas filas son CANCELADA/RECHAZADA/EXPIRADA", async () => {
    const { eventRepository, orderRepository } = makeDeps([
      { number: 30, orderStatus: "CANCELADA", orderExpiresAt: new Date(Date.now() + 60_000) },
      { number: 30, orderStatus: "RECHAZADA", orderExpiresAt: new Date(Date.now() + 60_000) },
    ]);
    const useCase = new GetAvailableNumbersUseCase(orderRepository, eventRepository);
    expect(await useCase.execute("event-1")).toEqual([]);
  });

  it("lanza NotFoundException si el evento no existe", async () => {
    const { eventRepository, orderRepository } = makeDeps([]);
    eventRepository.findById.mockResolvedValue(null);
    const useCase = new GetAvailableNumbersUseCase(orderRepository, eventRepository);
    await expect(useCase.execute("no-existe")).rejects.toThrow(NotFoundException);
  });
});
