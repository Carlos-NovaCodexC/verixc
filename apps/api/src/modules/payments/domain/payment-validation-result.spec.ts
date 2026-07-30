import Decimal from "decimal.js";
import { decidePayment } from "./payment-validation-result";
import { TransferLookupResult } from "./payment-validation-result";

const WALLET = "0xReceivingWallet0000000000000000000000";
const TOKEN = "0xTokenContract00000000000000000000000000";

function confirmed(overrides: Partial<Extract<TransferLookupResult, { kind: "confirmed" }>> = {}): TransferLookupResult {
  return {
    kind: "confirmed",
    blockNumber: 100n,
    to: WALLET,
    tokenContract: TOKEN,
    amount: new Decimal("10"),
    ...overrides,
  };
}

describe("decidePayment", () => {
  it("aprueba cuando wallet, token y monto exacto coinciden", () => {
    const result = decidePayment({
      transfer: confirmed({ amount: new Decimal("10") }),
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "aprobado" });
  });

  it("aprueba con nota de excedente cuando el monto es mayor al esperado", () => {
    const result = decidePayment({
      transfer: confirmed({ amount: new Decimal("10.5") }),
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "aprobado", note: "monto-excedente" });
  });

  it("compara direcciones sin sensibilidad a mayúsculas/minúsculas", () => {
    const result = decidePayment({
      transfer: confirmed({ to: WALLET.toUpperCase(), tokenContract: TOKEN.toUpperCase() }),
      expectedWallet: WALLET.toLowerCase(),
      expectedTokenContract: TOKEN.toLowerCase(),
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "aprobado" });
  });

  it("requiere revisión cuando el monto es insuficiente", () => {
    const result = decidePayment({
      transfer: confirmed({ amount: new Decimal("9.999999") }),
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "requiere-revision", reason: "monto-insuficiente" });
  });

  it("no pierde precisión con montos on-chain de 18 decimales (float nativo fallaría aquí)", () => {
    const result = decidePayment({
      transfer: confirmed({ amount: new Decimal("10.000000000000000001") }),
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "aprobado", note: "monto-excedente" });
  });

  it("rechaza automáticamente cuando la wallet destino no coincide", () => {
    const result = decidePayment({
      transfer: confirmed({ to: "0xOtraWalletDistinta00000000000000000" }),
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "rechazado", reason: "wallet-incorrecta" });
  });

  it("rechaza automáticamente cuando el contrato de token no coincide", () => {
    const result = decidePayment({
      transfer: confirmed({ tokenContract: "0xOtroTokenDistinto0000000000000000000" }),
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "rechazado", reason: "token-incorrecto" });
  });

  it("requiere revisión cuando los proveedores RPC no coinciden (anomalía)", () => {
    const result = decidePayment({
      transfer: { kind: "anomaly", ankrSummary: "bloque 100", chainstackSummary: "bloque 101" },
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "requiere-revision", reason: "anomalia-proveedores" });
  });

  it("queda pendiente cuando la transacción todavía no se encuentra", () => {
    const result = decidePayment({
      transfer: { kind: "not-found" },
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "pendiente", reason: "no-encontrada" });
  });

  it("queda pendiente cuando el bloque todavía no alcanzó finalidad", () => {
    const result = decidePayment({
      transfer: { kind: "pending-finality" },
      expectedWallet: WALLET,
      expectedTokenContract: TOKEN,
      expectedAmount: 10,
    });
    expect(result).toEqual({ outcome: "pendiente", reason: "finalidad-pendiente" });
  });
});
