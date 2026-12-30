import { computeExcess, pickPayableAmount } from "./payable-amount";

describe("pickPayableAmount", () => {
  it("suma una firma de 4 decimales entre 0.0001 y 0.0099 al total", () => {
    const amount = pickPayableAmount("4", new Set(), () => 0);
    expect(amount).toBe("4.0001");
    const max = pickPayableAmount("4", new Set(), () => 0.999999);
    expect(max).toBe("4.0099");
  });

  it("nunca repite un monto ya tomado por otra orden abierta", () => {
    const taken = new Set(["4.0001", "4.0002"]);
    expect(pickPayableAmount("4", taken, () => 0)).toBe("4.0003");
  });

  it("si se agotan las 99 firmas usa el rango ampliado (hasta 0.0999)", () => {
    const taken = new Set(Array.from({ length: 99 }, (_, i) => `4.${String(i + 1).padStart(4, "0")}`));
    const amount = pickPayableAmount("4", taken, () => 0);
    expect(amount).toBe("4.0100");
  });

  it("si se agotan todas las firmas devuelve null", () => {
    const taken = new Set(Array.from({ length: 999 }, (_, i) => `4.${String(i + 1).padStart(4, "0")}`));
    expect(pickPayableAmount("4", taken, () => 0)).toBeNull();
  });

  it("respeta totales con decimales", () => {
    expect(pickPayableAmount("4.5", new Set(), () => 0.5)).toMatch(/^4\.50\d\d$/);
  });
});

describe("computeExcess", () => {
  it("excedente = recibido - monto a pagar (o el total si la orden no tiene firma)", () => {
    expect(computeExcess("10.5", "10.0001", "10")).toBe("0.4999");
    expect(computeExcess("10.5", null, "10")).toBe("0.5");
  });
  it("sin excedente: devuelve null (pago exacto, o menor al monto firmado pero >= total)", () => {
    expect(computeExcess("10.0001", "10.0001", "10")).toBeNull();
    expect(computeExcess("10.0000", "10.0001", "10")).toBeNull();
  });
});
