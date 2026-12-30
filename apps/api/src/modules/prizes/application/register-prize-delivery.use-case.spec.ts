import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { EventDrawWinnerListRepository } from "../domain/event-draw-winner-list.repository";
import { PrizeDeliveryRepository } from "../domain/prize-delivery.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import Decimal from "decimal.js";
import { BscRpcClient } from "../../payments/infrastructure/bsc-rpc.client";
import { RegisterPrizeDeliveryUseCase } from "./register-prize-delivery.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x", eventDate: new Date(),
  selectionMethod: "LOTTERY" as const, digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1,
  salesCutoffMinutes: 120, receivingWalletAddress: null, lotteryName: null, prizeAmount: "100", prizeCurrency: "USDT_BEP20" as const, drawRuleVersion: 2, status: "FINALIZADA" as const,
  createdAt: new Date(), updatedAt: new Date(),
};
const baseWinnerRef = { id: "winner-1", eventId: "event-1", orderId: "order-1" };
const TOKEN = "0x55d398326f99059fF775485246999027B3197955";
const WALLET = "0x1111111111111111111111111111111111111111";
const HASH = "0x" + "a".repeat(64);
const confirmedTransfer = { kind: "confirmed" as const, blockNumber: 900n, to: WALLET, tokenContract: TOKEN, amount: new Decimal("100") };

const baseDelivery = {
  id: "delivery-1", eventDrawWinnerId: "winner-1", destinationWallet: "0x1111111111111111111111111111111111111111",
  deliveryTxHash: HASH, deliveredAt: new Date("2026-08-01T12:00:00.000Z"), registeredByUserId: "admin-1", createdAt: new Date(),
  verifiedOnChain: true, verifiedBlockNumber: 900n, verifiedAmount: null, verifiedTokenContract: TOKEN,
};

function makeDeps() {
  const eventRepository = { findById: jest.fn().mockResolvedValue(baseEvent) } as unknown as jest.Mocked<EventRepository>;
  const winnerListRepository = { findById: jest.fn().mockResolvedValue(baseWinnerRef), listByEvent: jest.fn() } as unknown as jest.Mocked<EventDrawWinnerListRepository>;
  const prizeDeliveryRepository = {
    findByEventDrawWinnerId: jest.fn().mockResolvedValue(null),
    findByTxHash: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockResolvedValue(baseDelivery),
  } as unknown as jest.Mocked<PrizeDeliveryRepository>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  const bscRpcClient = { getConfirmedTransfer: jest.fn().mockResolvedValue(confirmedTransfer) } as unknown as jest.Mocked<BscRpcClient>;
  return { eventRepository, winnerListRepository, prizeDeliveryRepository, recordAuditEvent, bscRpcClient };
}

const baseInput = {
  campaignId: "campaign-1", eventId: "event-1", eventDrawWinnerId: "winner-1",
  destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: HASH,
  deliveredAt: new Date("2026-08-01T12:00:00.000Z"), actorUserId: "admin-1", ip: null, userAgent: null,
};

describe("RegisterPrizeDeliveryUseCase", () => {
  beforeAll(() => {
    process.env.BSC_NETWORK = "testnet";
    process.env.BSC_USDT_CONTRACT_ADDRESS_TESTNET = TOKEN;
  });

  it("lanza NotFoundException si el evento no pertenece a la campaña", async () => {
    const deps = makeDeps();
    deps.eventRepository.findById.mockResolvedValue({ ...baseEvent, campaignId: "otra" });
    const useCase = new RegisterPrizeDeliveryUseCase(deps.eventRepository, deps.winnerListRepository, deps.prizeDeliveryRepository, deps.recordAuditEvent, deps.bscRpcClient);

    await expect(useCase.execute(baseInput)).rejects.toThrow(NotFoundException);
  });

  it("lanza NotFoundException si el ganador no pertenece al evento", async () => {
    const deps = makeDeps();
    deps.winnerListRepository.findById.mockResolvedValue({ ...baseWinnerRef, eventId: "otro-evento" });
    const useCase = new RegisterPrizeDeliveryUseCase(deps.eventRepository, deps.winnerListRepository, deps.prizeDeliveryRepository, deps.recordAuditEvent, deps.bscRpcClient);

    await expect(useCase.execute(baseInput)).rejects.toThrow(NotFoundException);
  });

  it("lanza BadRequestException si destinationWallet no es una dirección válida", async () => {
    const deps = makeDeps();
    const useCase = new RegisterPrizeDeliveryUseCase(deps.eventRepository, deps.winnerListRepository, deps.prizeDeliveryRepository, deps.recordAuditEvent, deps.bscRpcClient);

    await expect(useCase.execute({ ...baseInput, destinationWallet: "no-es-una-wallet" })).rejects.toThrow(BadRequestException);
    expect(deps.prizeDeliveryRepository.create).not.toHaveBeenCalled();
  });

  it("lanza ConflictException si el ganador ya tiene una entrega registrada — inmutable", async () => {
    const deps = makeDeps();
    deps.prizeDeliveryRepository.findByEventDrawWinnerId.mockResolvedValue(baseDelivery);
    const useCase = new RegisterPrizeDeliveryUseCase(deps.eventRepository, deps.winnerListRepository, deps.prizeDeliveryRepository, deps.recordAuditEvent, deps.bscRpcClient);

    await expect(useCase.execute(baseInput)).rejects.toThrow(ConflictException);
    expect(deps.prizeDeliveryRepository.create).not.toHaveBeenCalled();
  });

  it("éxito: registra la entrega y audita PRIZE_DELIVERY_REGISTERED con metadata completa", async () => {
    const deps = makeDeps();
    const useCase = new RegisterPrizeDeliveryUseCase(deps.eventRepository, deps.winnerListRepository, deps.prizeDeliveryRepository, deps.recordAuditEvent, deps.bscRpcClient);

    const result = await useCase.execute({ ...baseInput, actorUserId: "admin-1", ip: "127.0.0.1", userAgent: "test" });

    expect(result).toEqual(baseDelivery);
    expect(deps.prizeDeliveryRepository.create).toHaveBeenCalledWith({
      eventDrawWinnerId: "winner-1", destinationWallet: "0x1111111111111111111111111111111111111111",
      deliveryTxHash: HASH, deliveredAt: baseInput.deliveredAt, registeredByUserId: "admin-1",
      verifiedBlockNumber: 900n, verifiedAmount: "100", verifiedTokenContract: TOKEN,
    });
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      actorUserId: "admin-1", action: "PRIZE_DELIVERY_REGISTERED", entityType: "Event", entityId: "event-1",
      ip: "127.0.0.1", userAgent: "test",
      metadata: expect.objectContaining({
        eventDrawWinnerId: "winner-1", orderId: "order-1",
        destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: HASH, verifiedBlockNumber: "900", verifiedAmount: "100",
      }),
    }));
  });

  describe("verificación on-chain", () => {
    const build = (deps: ReturnType<typeof makeDeps>) =>
      new RegisterPrizeDeliveryUseCase(deps.eventRepository, deps.winnerListRepository, deps.prizeDeliveryRepository, deps.recordAuditEvent, deps.bscRpcClient);

    it("consulta la cadena con la wallet destino y el token de la moneda del premio", async () => {
      const deps = makeDeps();
      await build(deps).execute(baseInput);
      expect(deps.bscRpcClient.getConfirmedTransfer).toHaveBeenCalledWith(HASH, { to: WALLET, tokenContract: TOKEN });
    });

    it("acepta un monto mayor al premio", async () => {
      const deps = makeDeps();
      deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue({ ...confirmedTransfer, amount: new Decimal("150.5") });
      await build(deps).execute(baseInput);
      expect(deps.prizeDeliveryRepository.create).toHaveBeenCalled();
    });

    it.each([
      ["la transacción no existe", { kind: "not-found" }, "no se encontró"],
      ["el bloque aún no está finalizado", { kind: "pending-finality" }, "finalizad"],
      ["los proveedores RPC no coinciden", { kind: "anomaly", ankrSummary: "a", chainstackSummary: "b" }, "no coinciden"],
      ["la transferencia fue a otra wallet", { ...confirmedTransfer, to: "0x2222222222222222222222222222222222222222" }, "wallet"],
      ["el token es otro", { ...confirmedTransfer, tokenContract: "0x3333333333333333333333333333333333333333" }, "token"],
      ["el monto es menor al premio", { ...confirmedTransfer, amount: new Decimal("99.999999") }, "monto"],
    ])("no registra si %s", async (_l, transfer, text) => {
      const deps = makeDeps();
      deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue(transfer as never);
      await expect(build(deps).execute(baseInput)).rejects.toThrow(new RegExp(text, "i"));
      expect(deps.prizeDeliveryRepository.create).not.toHaveBeenCalled();
    });

    it("audita el intento fallido de verificación", async () => {
      const deps = makeDeps();
      deps.bscRpcClient.getConfirmedTransfer.mockResolvedValue({ ...confirmedTransfer, amount: new Decimal("1") });
      await expect(build(deps).execute(baseInput)).rejects.toThrow();
      expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "PRIZE_DELIVERY_VERIFICATION_FAILED" }));
    });

    it("hash ya usado en otra entrega responde 409 sin consultar la cadena", async () => {
      const deps = makeDeps();
      deps.prizeDeliveryRepository.findByTxHash.mockResolvedValue(baseDelivery);
      await expect(build(deps).execute(baseInput)).rejects.toThrow(/ya se usó/);
      expect(deps.bscRpcClient.getConfirmedTransfer).not.toHaveBeenCalled();
      expect(deps.prizeDeliveryRepository.create).not.toHaveBeenCalled();
    });

    it("evento antiguo sin monto de premio: no deja registrar (409)", async () => {
      const deps = makeDeps();
      deps.eventRepository.findById.mockResolvedValue({ ...baseEvent, prizeAmount: null, prizeCurrency: null });
      await expect(build(deps).execute(baseInput)).rejects.toThrow(ConflictException);
      expect(deps.bscRpcClient.getConfirmedTransfer).not.toHaveBeenCalled();
    });
  });
});
