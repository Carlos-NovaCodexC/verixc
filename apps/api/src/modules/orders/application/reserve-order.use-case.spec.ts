import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { CampaignRepository } from "../../campaigns/domain/campaign.repository";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { OrderRepository } from "../domain/order.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { TurnstileVerificationService } from "../infrastructure/turnstile-verification.service";
import { ReserveOrderUseCase } from "./reserve-order.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(Date.now() + 24 * 60 * 60_000), selectionMethod: "BLOCKCHAIN" as const, digitCount: 3,
  maxBuyersPerNumber: 1, numberPrice: 2, salesCutoffMinutes: 120,
  receivingWalletAddress: "0xWallet0000000000000000000000000000000", lotteryName: null, prizeAmount: "100", prizeCurrency: "USDT_BEP20" as const, drawRuleVersion: 2,
  status: "ACTIVA" as const, createdAt: new Date(), updatedAt: new Date(),
};

const baseCampaign = {
  id: "campaign-1", name: "x", description: "x", imageUrl: null, status: "ACTIVA" as const,
  currency: "USDT_BEP20" as const, rules: "x", createdAt: new Date(), updatedAt: new Date(),
};

const validInput = {
  eventId: "event-1",
  numbers: [10, 11],
  publicName: "Ana",
  whatsapp: "+50688887777",
  telegram: null,
  captchaToken: "captcha-valido",
  ip: "1.2.3.4",
  userAgent: "vitest",
};

function makeDeps() {
  const eventRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent),
    listByCampaign: jest.fn(), update: jest.fn(), findDueForBlockchainDraw: jest.fn(), delete: jest.fn(),
  } as jest.Mocked<EventRepository>;
  const campaignRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseCampaign),
    listWithEventCount: jest.fn(), update: jest.fn(), delete: jest.fn(),
  } as jest.Mocked<CampaignRepository>;
  const orderRepository = {
    reserveOrder: jest.fn().mockResolvedValue({
      status: "created",
      order: { id: "order-1", numbers: [{ number: 10 }, { number: 11 }] },
    }),
    findById: jest.fn(), findByAccessToken: jest.fn(), listByEvent: jest.fn(),
    updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
  } as unknown as jest.Mocked<OrderRepository>;
  const turnstileVerification = { verify: jest.fn().mockResolvedValue(true) } as unknown as TurnstileVerificationService;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { eventRepository, campaignRepository, orderRepository, turnstileVerification, recordAuditEvent };
}

describe("ReserveOrderUseCase", () => {
  it("crea la orden y registra auditoría cuando todo es válido", async () => {
    const deps = makeDeps();
    const useCase = new ReserveOrderUseCase(
      deps.orderRepository, deps.eventRepository, deps.campaignRepository, deps.turnstileVerification, deps.recordAuditEvent,
    );

    const result = await useCase.execute(validInput);

    expect(result.id).toBe("order-1");
    expect(deps.orderRepository.reserveOrder).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-1", numbers: [10, 11], maxBuyersPerNumber: 1, unitPrice: 2, currency: "USDT_BEP20" }),
    );
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: null, action: "ORDER_CREATED", entityId: "order-1" }),
    );
  });

  it("lanza NotFoundException si el evento no existe", async () => {
    const deps = makeDeps();
    deps.eventRepository.findById.mockResolvedValue(null);
    const useCase = new ReserveOrderUseCase(
      deps.orderRepository, deps.eventRepository, deps.campaignRepository, deps.turnstileVerification, deps.recordAuditEvent,
    );
    await expect(useCase.execute(validInput)).rejects.toThrow(NotFoundException);
  });

  it("lanza ConflictException si el evento no está ACTIVA", async () => {
    const deps = makeDeps();
    deps.eventRepository.findById.mockResolvedValue({ ...baseEvent, status: "BORRADOR" });
    const useCase = new ReserveOrderUseCase(
      deps.orderRepository, deps.eventRepository, deps.campaignRepository, deps.turnstileVerification, deps.recordAuditEvent,
    );
    await expect(useCase.execute(validInput)).rejects.toThrow(ConflictException);
  });

  it("lanza ConflictException si el margen de corte de ventas ya pasó", async () => {
    const deps = makeDeps();
    // eventDate en 30 min, salesCutoffMinutes de 120 min => el corte fue hace 90 min.
    deps.eventRepository.findById.mockResolvedValue({
      ...baseEvent, eventDate: new Date(Date.now() + 30 * 60_000), salesCutoffMinutes: 120,
    });
    const useCase = new ReserveOrderUseCase(
      deps.orderRepository, deps.eventRepository, deps.campaignRepository, deps.turnstileVerification, deps.recordAuditEvent,
    );
    await expect(useCase.execute(validInput)).rejects.toThrow(ConflictException);
    await expect(useCase.execute(validInput)).rejects.toThrow("las ventas para este evento ya cerraron");
    expect(deps.orderRepository.reserveOrder).not.toHaveBeenCalled();
  });

  it("permite reservar si el margen de corte de ventas todavía no llega", async () => {
    const deps = makeDeps();
    // eventDate en 3 horas, salesCutoffMinutes de 120 min => el corte es en 1 hora.
    deps.eventRepository.findById.mockResolvedValue({
      ...baseEvent, eventDate: new Date(Date.now() + 3 * 60 * 60_000), salesCutoffMinutes: 120,
    });
    const useCase = new ReserveOrderUseCase(
      deps.orderRepository, deps.eventRepository, deps.campaignRepository, deps.turnstileVerification, deps.recordAuditEvent,
    );
    const result = await useCase.execute(validInput);
    expect(result.id).toBe("order-1");
  });

  it("la reserva vence como máximo al cierre de ventas, aunque falten menos de 15 min para cerrar", async () => {
    const deps = makeDeps();
    const closeAt = Date.now() + 5 * 60_000;
    deps.eventRepository.findById.mockResolvedValue({
      ...baseEvent, salesCutoffMinutes: 120, eventDate: new Date(closeAt + 120 * 60_000),
    });
    const useCase = new ReserveOrderUseCase(
      deps.orderRepository, deps.eventRepository, deps.campaignRepository, deps.turnstileVerification, deps.recordAuditEvent,
    );
    await useCase.execute(validInput);
    expect(deps.orderRepository.reserveOrder.mock.calls[0][0].expiresAt.getTime()).toBe(closeAt);
  });

  it("lanza BadRequestException si el CAPTCHA es inválido, sin reservar nada", async () => {
    const deps = makeDeps();
    (deps.turnstileVerification.verify as jest.Mock).mockResolvedValue(false);
    const useCase = new ReserveOrderUseCase(
      deps.orderRepository, deps.eventRepository, deps.campaignRepository, deps.turnstileVerification, deps.recordAuditEvent,
    );
    await expect(useCase.execute(validInput)).rejects.toThrow(BadRequestException);
    expect(deps.orderRepository.reserveOrder).not.toHaveBeenCalled();
  });

  it("propaga el error si el CAPTCHA falla por error de red, sin reservar nada (fail-closed)", async () => {
    const deps = makeDeps();
    (deps.turnstileVerification.verify as jest.Mock).mockRejectedValue(new Error("fetch failed"));
    const useCase = new ReserveOrderUseCase(
      deps.orderRepository, deps.eventRepository, deps.campaignRepository, deps.turnstileVerification, deps.recordAuditEvent,
    );
    await expect(useCase.execute(validInput)).rejects.toThrow("fetch failed");
    expect(deps.orderRepository.reserveOrder).not.toHaveBeenCalled();
  });

  it("propaga el error de dominio si algún número está fuera de rango, sin llamar al CAPTCHA", async () => {
    const deps = makeDeps();
    const useCase = new ReserveOrderUseCase(
      deps.orderRepository, deps.eventRepository, deps.campaignRepository, deps.turnstileVerification, deps.recordAuditEvent,
    );
    await expect(useCase.execute({ ...validInput, numbers: [9999] })).rejects.toThrow();
    expect(deps.turnstileVerification.verify).not.toHaveBeenCalled();
  });

  it("lanza ConflictException con los números no disponibles cuando reserveOrder los rechaza", async () => {
    const deps = makeDeps();
    deps.orderRepository.reserveOrder.mockResolvedValue({ status: "unavailable", numbers: [10] });
    const useCase = new ReserveOrderUseCase(
      deps.orderRepository, deps.eventRepository, deps.campaignRepository, deps.turnstileVerification, deps.recordAuditEvent,
    );
    await expect(useCase.execute(validInput)).rejects.toThrow(ConflictException);
    expect(deps.recordAuditEvent.execute).not.toHaveBeenCalled();
  });
});
