import {
  canTransitionOrderStatus,
  isHoldingNumber,
  MAX_NUMBERS_PER_ORDER,
  validateNumberInRange,
  validateOrderQuantity,
} from "./order";

describe("canTransitionOrderStatus", () => {
  it("permite RESERVADA -> EXPIRADA y RESERVADA -> CANCELADA", () => {
    expect(canTransitionOrderStatus("RESERVADA", "EXPIRADA")).toBe(true);
    expect(canTransitionOrderStatus("RESERVADA", "CANCELADA")).toBe(true);
  });

  it("rechaza cualquier otra transición no implementada en este módulo", () => {
    expect(canTransitionOrderStatus("RESERVADA", "APROBADA")).toBe(false);
    expect(canTransitionOrderStatus("EXPIRADA", "RESERVADA")).toBe(false);
    expect(canTransitionOrderStatus("CANCELADA", "RESERVADA")).toBe(false);
  });
});

describe("isHoldingNumber", () => {
  const now = new Date("2026-01-01T12:00:00Z");

  it("PAGO_EN_VERIFICACION, APROBADA y REQUIERE_REVISION siempre ocupan cupo", () => {
    expect(isHoldingNumber({ status: "PAGO_EN_VERIFICACION", expiresAt: new Date("2020-01-01") }, now)).toBe(true);
    expect(isHoldingNumber({ status: "APROBADA", expiresAt: new Date("2020-01-01") }, now)).toBe(true);
    expect(isHoldingNumber({ status: "REQUIERE_REVISION", expiresAt: new Date("2020-01-01") }, now)).toBe(true);
  });

  it("RESERVADA ocupa cupo solo si expiresAt no ha pasado", () => {
    expect(isHoldingNumber({ status: "RESERVADA", expiresAt: new Date("2026-01-01T12:30:00Z") }, now)).toBe(true);
    expect(isHoldingNumber({ status: "RESERVADA", expiresAt: new Date("2026-01-01T11:30:00Z") }, now)).toBe(false);
  });

  it("EXPIRADA, CANCELADA y RECHAZADA nunca ocupan cupo", () => {
    expect(isHoldingNumber({ status: "EXPIRADA", expiresAt: new Date("2030-01-01") }, now)).toBe(false);
    expect(isHoldingNumber({ status: "CANCELADA", expiresAt: new Date("2030-01-01") }, now)).toBe(false);
    expect(isHoldingNumber({ status: "RECHAZADA", expiresAt: new Date("2030-01-01") }, now)).toBe(false);
  });
});

describe("validateNumberInRange", () => {
  it("acepta números dentro del rango de digitCount", () => {
    expect(() => validateNumberInRange(0, 2)).not.toThrow();
    expect(() => validateNumberInRange(99, 2)).not.toThrow();
    expect(() => validateNumberInRange(9999, 4)).not.toThrow();
  });

  it("rechaza números fuera de rango o no enteros", () => {
    expect(() => validateNumberInRange(100, 2)).toThrow();
    expect(() => validateNumberInRange(-1, 2)).toThrow();
    expect(() => validateNumberInRange(1.5, 2)).toThrow();
  });
});

describe("validateOrderQuantity", () => {
  it("acepta una lista no vacía sin duplicados hasta MAX_NUMBERS_PER_ORDER", () => {
    expect(() => validateOrderQuantity([1, 2, 3])).not.toThrow();
    expect(() => validateOrderQuantity(Array.from({ length: MAX_NUMBERS_PER_ORDER }, (_, i) => i))).not.toThrow();
  });

  it("rechaza lista vacía", () => {
    expect(() => validateOrderQuantity([])).toThrow("al menos un número");
  });

  it("rechaza más de MAX_NUMBERS_PER_ORDER números", () => {
    const tooMany = Array.from({ length: MAX_NUMBERS_PER_ORDER + 1 }, (_, i) => i);
    expect(() => validateOrderQuantity(tooMany)).toThrow(`${MAX_NUMBERS_PER_ORDER}`);
  });

  it("rechaza números duplicados", () => {
    expect(() => validateOrderQuantity([1, 2, 2])).toThrow("duplicados");
  });
});
