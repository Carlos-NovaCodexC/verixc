import { EventDrawRepository } from "../domain/event-draw.repository";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { OrderRepository } from "../../orders/domain/order.repository";
import { BscRpcClient } from "../../payments/infrastructure/bsc-rpc.client";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { FinalizeEventDrawUseCase } from "./finalize-event-draw.use-case";
import { RunEventDrawUseCase } from "./run-event-draw.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x", eventDate: new Date(),
  selectionMethod: "BLOCKCHAIN" as const, digitCount: 2, maxBuyersPerNumber: 3, numberPrice: 1,
  salesCutoffMinutes: 120, receivingWalletAddress: "0xWallet0000000000000000000000000000000",
  status: "ACTIVA" as const, createdAt: new Date(), updatedAt: new Date(),
};

function makeEventDrawRepository(overrides: Partial<jest.Mocked<EventDrawRepository>> = {}): jest.Mocked<EventDrawRepository> {
  return {
    claimAttempt: jest.fn().mockResolvedValue(true), findByEventId: jest.fn(),
    rescheduleWithoutProgress: jest.fn(), recordFailedAttempt: jest.fn(), completeDraw: jest.fn(), ensureExistsForManualEntry: jest.fn(), deleteIfNotCompleted: jest.fn(), ...overrides,
  };
}

function makeEventRepository(overrides: Partial<jest.Mocked<EventRepository>> = {}): jest.Mocked<EventRepository> {
  return {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent), listByCampaign: jest.fn(),
    update: jest.fn(), findDueForBlockchainDraw: jest.fn(),
    delete: jest.fn(), ...overrides,
  };
}

function makeOrderRepository(overrides: Partial<jest.Mocked<OrderRepository>> = {}): jest.Mocked<OrderRepository> {
  return {
    reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn(), listByEvent: jest.fn(),
    existsByEvent: jest.fn(), existsApprovedByEvent: jest.fn().mockResolvedValue(true),
    findApprovedByEventAndNumber: jest.fn().mockResolvedValue([]),
    updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(), findByContactAndHashTail: jest.fn(), listForExport: jest.fn(), ...overrides,
  };
}

function makeBscRpcClient(overrides: Partial<jest.Mocked<BscRpcClient>> = {}): jest.Mocked<BscRpcClient> {
  return { getConfirmedTransfer: jest.fn(), getLatestFinalizedBlockCrossChecked: jest.fn(), ...overrides } as unknown as jest.Mocked<BscRpcClient>;
}

describe("RunEventDrawUseCase", () => {
  it("no hace nada si el claim falla (ya reclamado, o no toca todavía)", async () => {
    const eventDrawRepository = makeEventDrawRepository({ claimAttempt: jest.fn().mockResolvedValue(false) });
    const eventRepository = makeEventRepository();
    const orderRepository = makeOrderRepository();
    const bscRpcClient = makeBscRpcClient();
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new RunEventDrawUseCase(eventDrawRepository, eventRepository, orderRepository, bscRpcClient, finalizeEventDraw, recordAuditEvent);

    await useCase.execute("event-1");

    expect(eventRepository.findById).not.toHaveBeenCalled();
  });

  it("no hace nada si el evento ya no está ACTIVA", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const eventRepository = makeEventRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, status: "CANCELADA" }) });
    const orderRepository = makeOrderRepository();
    const bscRpcClient = makeBscRpcClient();
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new RunEventDrawUseCase(eventDrawRepository, eventRepository, orderRepository, bscRpcClient, finalizeEventDraw, recordAuditEvent);

    await useCase.execute("event-1");

    expect(bscRpcClient.getLatestFinalizedBlockCrossChecked).not.toHaveBeenCalled();
  });

  it("sin ninguna orden APROBADA: salta la llamada RPC y reprograma sin incrementar attemptCount", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const eventRepository = makeEventRepository();
    const orderRepository = makeOrderRepository({ existsApprovedByEvent: jest.fn().mockResolvedValue(false) });
    const bscRpcClient = makeBscRpcClient();
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new RunEventDrawUseCase(eventDrawRepository, eventRepository, orderRepository, bscRpcClient, finalizeEventDraw, recordAuditEvent);

    await useCase.execute("event-1");

    expect(bscRpcClient.getLatestFinalizedBlockCrossChecked).not.toHaveBeenCalled();
    expect(eventDrawRepository.rescheduleWithoutProgress).toHaveBeenCalledWith("event-1", expect.any(Date));
    expect(eventDrawRepository.recordFailedAttempt).not.toHaveBeenCalled();
  });

  it("anomaly: reprograma, audita DRAW_PROVIDER_ANOMALY, no incrementa attemptCount", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const eventRepository = makeEventRepository();
    const orderRepository = makeOrderRepository();
    const bscRpcClient = makeBscRpcClient({
      getLatestFinalizedBlockCrossChecked: jest.fn().mockResolvedValue({ kind: "anomaly", ankrSummary: "a", chainstackSummary: "b" }),
    });
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new RunEventDrawUseCase(eventDrawRepository, eventRepository, orderRepository, bscRpcClient, finalizeEventDraw, recordAuditEvent);

    await useCase.execute("event-1");

    expect(eventDrawRepository.rescheduleWithoutProgress).toHaveBeenCalledWith("event-1", expect.any(Date));
    expect(eventDrawRepository.recordFailedAttempt).not.toHaveBeenCalled();
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "DRAW_PROVIDER_ANOMALY" }));
  });

  it("unavailable: reprograma, audita DRAW_RPC_UNAVAILABLE", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const eventRepository = makeEventRepository();
    const orderRepository = makeOrderRepository();
    const bscRpcClient = makeBscRpcClient({
      getLatestFinalizedBlockCrossChecked: jest.fn().mockResolvedValue({ kind: "unavailable" }),
    });
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new RunEventDrawUseCase(eventDrawRepository, eventRepository, orderRepository, bscRpcClient, finalizeEventDraw, recordAuditEvent);

    await useCase.execute("event-1");

    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "DRAW_RPC_UNAVAILABLE" }));
  });

  it("bloque consultado, nadie tenía el número calculado: recordFailedAttempt (attemptCount++) + DRAW_NO_WINNER", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const eventRepository = makeEventRepository();
    const orderRepository = makeOrderRepository({ findApprovedByEventAndNumber: jest.fn().mockResolvedValue([]) });
    const bscRpcClient = makeBscRpcClient({
      getLatestFinalizedBlockCrossChecked: jest.fn().mockResolvedValue({ kind: "confirmed", blockNumber: 100n, blockHash: "0xhash" }),
    });
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new RunEventDrawUseCase(eventDrawRepository, eventRepository, orderRepository, bscRpcClient, finalizeEventDraw, recordAuditEvent);

    await useCase.execute("event-1");

    expect(eventDrawRepository.recordFailedAttempt).toHaveBeenCalledWith(
      "event-1",
      expect.objectContaining({ blockNumber: 100n, blockHash: "0xhash" }),
      expect.any(Date),
    );
    expect(finalizeEventDraw.execute).not.toHaveBeenCalled();
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "DRAW_NO_WINNER" }));
  });

  it("hay ganador: llama a FinalizeEventDrawUseCase con la evidencia completa, sin reprogramar", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const eventRepository = makeEventRepository();
    const orderRepository = makeOrderRepository({ findApprovedByEventAndNumber: jest.fn().mockResolvedValue([{ id: "order-1" }]) });
    const bscRpcClient = makeBscRpcClient({
      getLatestFinalizedBlockCrossChecked: jest.fn().mockResolvedValue({ kind: "confirmed", blockNumber: 100n, blockHash: "0xhash" }),
    });
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new RunEventDrawUseCase(eventDrawRepository, eventRepository, orderRepository, bscRpcClient, finalizeEventDraw, recordAuditEvent);

    await useCase.execute("event-1");

    expect(finalizeEventDraw.execute).toHaveBeenCalledWith(expect.objectContaining({
      eventId: "event-1", method: "BLOCKCHAIN", blockNumber: 100n, blockHash: "0xhash",
    }));
    expect(eventDrawRepository.rescheduleWithoutProgress).not.toHaveBeenCalled();
    expect(eventDrawRepository.recordFailedAttempt).not.toHaveBeenCalled();
  });
});
