import { assessPostponement, assessRefundRequest, PostponementRuleError } from "./postponement";

const now = new Date("2026-12-30T12:00:00Z");
const event = { status: "ACTIVA" as const, drawRuleVersion: 2, eventDate: new Date("2027-01-10T20:00:00Z") };
const base = { event, hasFreeze: false, now, newDate: new Date("2027-01-17T20:00:00Z"), reason: "No se vendieron todos los números" };

function kind(fn: () => void): string | null {
  try { fn(); return null; } catch (e) { return e instanceof PostponementRuleError ? e.kind : "otro"; }
}

describe("assessPostponement", () => {
  it("permite posponer una fecha futura antes del congelamiento", () => {
    expect(kind(() => assessPostponement(base))).toBeNull();
  });
  it.each([
    ["motivo vacío", { reason: "  " }],
    ["motivo muy corto", { reason: "corto" }],
    ["motivo larguísimo", { reason: "x".repeat(501) }],
    ["misma fecha", { newDate: event.eventDate }],
    ["adelantar la fecha", { newDate: new Date("2027-01-05T20:00:00Z") }],
    ["fecha inválida", { newDate: new Date("nope") }],
  ])("rechaza %s como dato inválido", (_l, patch) => {
    expect(kind(() => assessPostponement({ ...base, ...patch }))).toBe("invalid");
  });
  it.each([
    ["evento no activo", { event: { ...event, status: "FINALIZADA" as const } }],
    ["regla original (v1)", { event: { ...event, drawRuleVersion: 1 } }],
    ["lista ya congelada", { hasFreeze: true }],
    ["ya pasó T−10 min", { now: new Date("2027-01-10T19:55:00Z") }],
  ])("bloquea con %s", (_l, patch) => {
    expect(kind(() => assessPostponement({ ...base, ...patch }))).toBe("conflict");
  });
  it("acepta justo antes de T−10 min", () => {
    expect(kind(() => assessPostponement({ ...base, now: new Date("2027-01-10T19:49:59Z") }))).toBeNull();
  });
});

describe("assessRefundRequest", () => {
  const refund = { orderStatus: "APROBADA" as const, event, hasFreeze: false, postponementCount: 1, now };
  it("permite pedir devolución de una orden aprobada tras un aplazamiento y antes del congelamiento", () => {
    expect(kind(() => assessRefundRequest(refund))).toBeNull();
  });
  it.each([
    ["orden no aprobada", { orderStatus: "RESERVADA" as const }],
    ["sin aplazamiento previo", { postponementCount: 0 }],
    ["lista congelada", { hasFreeze: true }],
    ["ya pasó T−10 min", { now: new Date("2027-01-10T19:55:00Z") }],
    ["evento no activo", { event: { ...event, status: "FINALIZADA" as const } }],
  ])("bloquea con %s", (_l, patch) => {
    expect(kind(() => assessRefundRequest({ ...refund, ...patch }))).toBe("conflict");
  });
});
