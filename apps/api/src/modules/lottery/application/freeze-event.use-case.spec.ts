import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { GetOrGenerateEventAuditReportUseCase } from "../../public-audit/application/get-or-generate-event-audit-report.use-case";
import { EventFreeze } from "../domain/event-freeze";
import { EventFreezeRepository } from "../domain/event-freeze.repository";
import { FreezeEventUseCase } from "./freeze-event.use-case";

const DRAW_AT = new Date("2027-01-01T20:00:00Z");
const event = {
  id: "event-1", eventDate: DRAW_AT, salesCutoffMinutes: 90, status: "ACTIVA", drawRuleVersion: 2, digitCount: 2,
};
const frozen: EventFreeze = {
  id: "f1", eventId: "event-1", frozenAt: new Date(), freezeAt: new Date("2027-01-01T19:50:00Z"),
  closeAt: new Date("2027-01-01T18:30:00Z"), numbers: [3, 9], numbersSha256: "a".repeat(64),
  approvedOrdersCount: 2, excludedOrdersCount: 1, lateFreeze: false,
};

function setup(overrides: { event?: unknown; existing?: EventFreeze | null } = {}) {
  const eventRepository = {
    findById: jest.fn().mockResolvedValue("event" in overrides ? overrides.event : event),
  } as unknown as jest.Mocked<EventRepository>;
  const freezeRepository = {
    findByEventId: jest.fn().mockResolvedValue(overrides.existing ?? null),
    freeze: jest.fn().mockResolvedValue(frozen),
  } as unknown as jest.Mocked<EventFreezeRepository>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as jest.Mocked<RecordAuditEventUseCase>;
  const report = { execute: jest.fn().mockResolvedValue({ status: "disponible" }) } as unknown as jest.Mocked<GetOrGenerateEventAuditReportUseCase>;
  const useCase = new FreezeEventUseCase(eventRepository, freezeRepository, recordAuditEvent, report);
  return { useCase, eventRepository, freezeRepository, recordAuditEvent, report };
}

describe("FreezeEventUseCase", () => {
  it("antes de T-10 min no congela nada", async () => {
    const { useCase, freezeRepository } = setup();
    expect(await useCase.execute("event-1", new Date("2027-01-01T19:49:59Z"))).toBeNull();
    expect(freezeRepository.freeze).not.toHaveBeenCalled();
  });

  it("a T-10 min congela con cierre = T - corte y freezeAt = T - 10, audita y genera el PDF oficial", async () => {
    const { useCase, freezeRepository, recordAuditEvent, report } = setup();

    const result = await useCase.execute("event-1", new Date("2027-01-01T19:50:20Z"));

    expect(result).toBe(frozen);
    expect(freezeRepository.freeze).toHaveBeenCalledWith("event-1", {
      freezeAt: new Date("2027-01-01T19:50:00Z"), closeAt: new Date("2027-01-01T18:30:00Z"), lateFreeze: false,
    });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      action: "EVENT_FROZEN", entityId: "event-1",
      metadata: expect.objectContaining({ numbersCount: 2, numbersSha256: "a".repeat(64), excludedOrdersCount: 1, lateFreeze: false }),
    }));
    expect(report.execute).toHaveBeenCalledWith("event-1");
  });

  it("si el servidor estuvo caído (más de 2 min tarde) lo marca como lateFreeze", async () => {
    const { useCase, freezeRepository } = setup();
    await useCase.execute("event-1", new Date("2027-01-01T19:55:00Z"));
    expect(freezeRepository.freeze).toHaveBeenCalledWith("event-1", expect.objectContaining({ lateFreeze: true }));
  });

  it("es idempotente: si ya está congelado devuelve el existente sin auditar de nuevo", async () => {
    const { useCase, freezeRepository, recordAuditEvent } = setup({ existing: frozen });
    expect(await useCase.execute("event-1", new Date("2027-01-01T19:59:00Z"))).toBe(frozen);
    expect(freezeRepository.freeze).not.toHaveBeenCalled();
    expect(recordAuditEvent.execute).not.toHaveBeenCalled();
  });

  it.each([
    ["no existe", null],
    ["no está ACTIVA", { ...event, status: "CANCELADA" }],
    ["usa la regla original", { ...event, drawRuleVersion: 1 }],
  ])("no congela si el evento %s", async (_label, ev) => {
    const { useCase, freezeRepository } = setup({ event: ev });
    expect(await useCase.execute("event-1", new Date("2027-01-01T19:59:00Z"))).toBeNull();
    expect(freezeRepository.freeze).not.toHaveBeenCalled();
  });

  it("si falla la generación del PDF el congelamiento igual queda hecho (se reintenta al consultar la auditoría)", async () => {
    const { useCase, report } = setup();
    report.execute.mockRejectedValue(new Error("disco lleno"));
    await expect(useCase.execute("event-1", new Date("2027-01-01T19:50:20Z"))).resolves.toBe(frozen);
  });
});
