import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { BscRpcClient } from "../../payments/infrastructure/bsc-rpc.client";
import { computeWinnerIndex } from "../domain/draw-rule-ab";
import { EventDrawRepository } from "../domain/event-draw.repository";
import { EventFreeze } from "../domain/event-freeze";
import { EventFreezeRepository } from "../domain/event-freeze.repository";
import { FinalizeEventDrawUseCase } from "./finalize-event-draw.use-case";
import { FreezeEventUseCase } from "./freeze-event.use-case";
import { RunEventDrawAbUseCase } from "./run-event-draw-ab.use-case";

const NOW = new Date("2027-01-01T20:00:30Z");
const event = {
  id: "11111111-2222-3333-4444-555555555555", eventDate: new Date("2027-01-01T20:00:00Z"), digitCount: 3,
  salesCutoffMinutes: 90, status: "ACTIVA", drawRuleVersion: 2,
};
const freeze: EventFreeze = {
  id: "f1", eventId: event.id, frozenAt: new Date(), freezeAt: new Date(), closeAt: new Date(),
  numbers: [4, 17, 250, 999], numbersSha256: "a".repeat(64), approvedOrdersCount: 4, excludedOrdersCount: 0, lateFreeze: false,
};
const BLOCK_HASH = "0x" + "9c".repeat(32);
const confirmedBlock = {
  kind: "confirmed" as const, blockNumber: 5000n, blockHash: BLOCK_HASH, blockTimestamp: new Date("2027-01-01T20:00:01Z"), crossChecked: true,
};

function setup(opts: { event?: unknown; claim?: boolean; freeze?: EventFreeze | null; block?: unknown } = {}) {
  const eventDrawRepository = {
    claimAttempt: jest.fn().mockResolvedValue(opts.claim ?? true),
    rescheduleWithoutProgress: jest.fn(), deleteIfNotCompleted: jest.fn(),
  } as unknown as jest.Mocked<EventDrawRepository>;
  const eventRepository = {
    findById: jest.fn().mockResolvedValue("event" in opts ? opts.event : event), update: jest.fn(),
  } as unknown as jest.Mocked<EventRepository>;
  const freezeRepository = {
    findByEventId: jest.fn().mockResolvedValue("freeze" in opts ? opts.freeze : freeze),
  } as unknown as jest.Mocked<EventFreezeRepository>;
  const freezeEvent = { execute: jest.fn().mockResolvedValue(freeze) } as unknown as jest.Mocked<FreezeEventUseCase>;
  const bscRpcClient = { findDrawBlock: jest.fn().mockResolvedValue(opts.block ?? confirmedBlock) } as unknown as jest.Mocked<BscRpcClient>;
  const finalize = { execute: jest.fn().mockResolvedValue({ winnersCount: 1 }) } as unknown as jest.Mocked<FinalizeEventDrawUseCase>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as jest.Mocked<RecordAuditEventUseCase>;
  const useCase = new RunEventDrawAbUseCase(
    eventDrawRepository, eventRepository, freezeRepository, freezeEvent, bscRpcClient, finalize, recordAuditEvent,
  );
  return { useCase, eventDrawRepository, eventRepository, freezeRepository, freezeEvent, bscRpcClient, finalize, recordAuditEvent };
}

describe("RunEventDrawAbUseCase", () => {
  it("elige el ganador con SHA256(blockHash + eventId) mod N sobre la lista congelada y finaliza con la evidencia completa", async () => {
    const { useCase, finalize, bscRpcClient } = setup();
    await useCase.execute(event.id, NOW);

    const expected = computeWinnerIndex(BLOCK_HASH, event.id, 4);
    expect(bscRpcClient.findDrawBlock).toHaveBeenCalledWith(event.eventDate);
    expect(finalize.execute).toHaveBeenCalledWith(expect.objectContaining({
      eventId: event.id, method: "BLOCKCHAIN",
      winningNumber: String([4, 17, 250, 999][expected.index]).padStart(3, "0"),
      winnerIndex: expected.index, soldNumbersCount: 4, sha256Hash: expected.sha256Hash,
      blockNumber: 5000n, blockHash: BLOCK_HASH, blockTimestamp: confirmedBlock.blockTimestamp,
      blockFinalized: true, crossChecked: true, actorUserId: null,
    }));
  });

  it("no hace nada si otro proceso ya reclamó el intento", async () => {
    const { useCase, eventRepository } = setup({ claim: false });
    await useCase.execute(event.id, NOW);
    expect(eventRepository.findById).not.toHaveBeenCalled();
  });

  it.each([
    ["no está ACTIVA", { ...event, status: "FINALIZADA" }],
    ["usa la regla original", { ...event, drawRuleVersion: 1 }],
    ["aún no llegó la hora", { ...event, eventDate: new Date("2027-01-01T21:00:00Z") }],
    ["no existe", null],
  ])("no sortea si el evento %s", async (_l, ev) => {
    const { useCase, finalize, bscRpcClient } = setup({ event: ev });
    await useCase.execute(event.id, NOW);
    expect(finalize.execute).not.toHaveBeenCalled();
    expect(bscRpcClient.findDrawBlock).not.toHaveBeenCalled();
  });

  it("servidor caído en T: si no se congeló, congela ahora (tardío) y sortea el mismo bloque", async () => {
    const { useCase, freezeEvent, finalize } = setup({ freeze: null });
    await useCase.execute(event.id, NOW);
    expect(freezeEvent.execute).toHaveBeenCalledWith(event.id, NOW);
    expect(finalize.execute).toHaveBeenCalled();
  });

  it("sin ventas (lista vacía): cancela el evento, audita y NO consulta la cadena", async () => {
    const empty = { ...freeze, numbers: [], approvedOrdersCount: 0 };
    const { useCase, eventRepository, eventDrawRepository, recordAuditEvent, bscRpcClient, finalize } = setup({ freeze: empty });
    await useCase.execute(event.id, NOW);

    expect(eventRepository.update).toHaveBeenCalledWith(event.id, { status: "CANCELADA" });
    expect(eventDrawRepository.deleteIfNotCompleted).toHaveBeenCalledWith(event.id);
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "EVENT_CANCELLED_NO_SALES", entityId: event.id }));
    expect(bscRpcClient.findDrawBlock).not.toHaveBeenCalled();
    expect(finalize.execute).not.toHaveBeenCalled();
  });

  it("bloque aún no finalizado: reprograma sin sortear ni auditar anomalías", async () => {
    const { useCase, eventDrawRepository, finalize, recordAuditEvent } = setup({ block: { kind: "not-final-yet" } });
    await useCase.execute(event.id, NOW);
    expect(eventDrawRepository.rescheduleWithoutProgress).toHaveBeenCalledWith(event.id, new Date(NOW.getTime() + 30_000));
    expect(finalize.execute).not.toHaveBeenCalled();
    expect(recordAuditEvent.execute).not.toHaveBeenCalled();
  });

  it("proveedores RPC que no coinciden: anomalía auditada, NO procede y reintenta (mismo bloque)", async () => {
    const { useCase, eventDrawRepository, finalize, recordAuditEvent } = setup({
      block: { kind: "anomaly", ankrSummary: "a", chainstackSummary: "b" },
    });
    await useCase.execute(event.id, NOW);
    expect(finalize.execute).not.toHaveBeenCalled();
    expect(eventDrawRepository.rescheduleWithoutProgress).toHaveBeenCalledWith(event.id, new Date(NOW.getTime() + 60_000));
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      action: "DRAW_PROVIDER_ANOMALY", metadata: { ankrSummary: "a", chainstackSummary: "b" },
    }));
  });

  it("RPC caído: audita y reintenta", async () => {
    const { useCase, eventDrawRepository, finalize, recordAuditEvent } = setup({ block: { kind: "unavailable" } });
    await useCase.execute(event.id, NOW);
    expect(finalize.execute).not.toHaveBeenCalled();
    expect(eventDrawRepository.rescheduleWithoutProgress).toHaveBeenCalled();
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "DRAW_RPC_UNAVAILABLE" }));
  });
});
