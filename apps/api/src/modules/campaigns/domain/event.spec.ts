import { canTransitionEventStatus, validateDigitCount, validateMaxBuyersPerNumber } from "./event";

describe("canTransitionEventStatus", () => {
  it("permite BORRADOR -> ACTIVA, ACTIVA -> FINALIZADA, y {BORRADOR,ACTIVA} -> CANCELADA", () => {
    expect(canTransitionEventStatus("BORRADOR", "ACTIVA")).toBe(true);
    expect(canTransitionEventStatus("ACTIVA", "FINALIZADA")).toBe(true);
    expect(canTransitionEventStatus("BORRADOR", "CANCELADA")).toBe(true);
    expect(canTransitionEventStatus("ACTIVA", "CANCELADA")).toBe(true);
  });

  it("rechaza transiciones inválidas y desde estados terminales", () => {
    expect(canTransitionEventStatus("BORRADOR", "FINALIZADA")).toBe(false);
    expect(canTransitionEventStatus("FINALIZADA", "ACTIVA")).toBe(false);
    expect(canTransitionEventStatus("CANCELADA", "BORRADOR")).toBe(false);
  });
});

describe("validateDigitCount", () => {
  it("acepta 2, 3 y 4", () => {
    expect(() => validateDigitCount(2)).not.toThrow();
    expect(() => validateDigitCount(3)).not.toThrow();
    expect(() => validateDigitCount(4)).not.toThrow();
  });

  it("rechaza cualquier otro valor", () => {
    expect(() => validateDigitCount(5)).toThrow("digitCount debe ser 2, 3 o 4");
    expect(() => validateDigitCount(1)).toThrow("digitCount debe ser 2, 3 o 4");
  });
});

describe("validateMaxBuyersPerNumber", () => {
  it("acepta enteros positivos", () => {
    expect(() => validateMaxBuyersPerNumber(1)).not.toThrow();
    expect(() => validateMaxBuyersPerNumber(10)).not.toThrow();
  });

  it("rechaza cero, negativos y no enteros", () => {
    expect(() => validateMaxBuyersPerNumber(0)).toThrow("maxBuyersPerNumber debe ser un entero positivo");
    expect(() => validateMaxBuyersPerNumber(-1)).toThrow();
    expect(() => validateMaxBuyersPerNumber(1.5)).toThrow();
  });
});
