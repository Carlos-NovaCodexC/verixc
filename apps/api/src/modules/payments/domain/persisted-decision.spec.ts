import Decimal from "decimal.js";
import { buildPersistedDecision } from "./persisted-decision";

const transfer = (amount: string) => ({ kind: "confirmed" as const, blockNumber: 7n, to: "0xw", tokenContract: "0xt", amount: new Decimal(amount) });

describe("buildPersistedDecision", () => {
  it("aprobado exacto: sin excedente", () => {
    expect(buildPersistedDecision({ outcome: "aprobado" }, transfer("10.0001"), { payableAmount: 10.0001, totalValue: 10 })).toEqual({
      status: "APROBADA", paymentAmountReceived: "10.000100000000000000", paymentTokenContract: "0xt", paymentBlockNumber: 7n,
    });
  });
  it("aprobado de más: guarda el excedente sobre el monto a pagar", () => {
    const d = buildPersistedDecision({ outcome: "aprobado", note: "monto-excedente" }, transfer("12"), { payableAmount: 10.0001, totalValue: 10 });
    expect(d.excessAmount).toBe("1.9999");
  });
  it("orden anterior a E5 (sin firma): excedente sobre el total", () => {
    expect(buildPersistedDecision({ outcome: "aprobado", note: "monto-excedente" }, transfer("12"), { payableAmount: null, totalValue: 10 }).excessAmount).toBe("2");
  });
  it("revisión por monto insuficiente: guarda el motivo y nunca excedente", () => {
    const d = buildPersistedDecision({ outcome: "requiere-revision", reason: "monto-insuficiente" }, transfer("9"), { payableAmount: 10.0001, totalValue: 10 });
    expect(d).toEqual(expect.objectContaining({ status: "REQUIERE_REVISION", rejectionReason: "monto-insuficiente" }));
    expect(d.excessAmount).toBeUndefined();
  });
  it("rechazado: motivo", () => {
    expect(buildPersistedDecision({ outcome: "rechazado", reason: "wallet-incorrecta" }, transfer("10"), { payableAmount: null, totalValue: 10 }).rejectionReason).toBe("wallet-incorrecta");
  });
});
