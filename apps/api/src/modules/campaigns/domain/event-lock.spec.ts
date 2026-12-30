import { findChangedLockedFields, Event } from "./event";

const base: Event = {
  id: "e1", campaignId: "c1", name: "n", prizeDescription: "p", eventDate: new Date("2027-01-01T20:00:00Z"),
  selectionMethod: "BLOCKCHAIN", digitCount: 3, maxBuyersPerNumber: 1, numberPrice: 2, salesCutoffMinutes: 120,
  receivingWalletAddress: null, lotteryName: null, prizeAmount: "100", prizeCurrency: "USDT_BEP20",
  drawRuleVersion: 2, status: "ACTIVA", createdAt: new Date(), updatedAt: new Date(),
};
const sameInput = {
  name: "n", prizeDescription: "p", eventDate: new Date("2027-01-01T20:00:00Z"), selectionMethod: "BLOCKCHAIN" as const,
  digitCount: 3, maxBuyersPerNumber: 1, numberPrice: 2, salesCutoffMinutes: 120, lotteryName: null,
  prizeAmount: "100.000000", prizeCurrency: "USDT_BEP20" as const,
};

describe("findChangedLockedFields", () => {
  it("no reporta cambios si los campos críticos son equivalentes (misma fecha, mismo monto con otro formato)", () => {
    expect(findChangedLockedFields(base, sameInput)).toEqual([]);
  });

  it("permite cambiar nombre, descripción del premio y lotería (no críticos)", () => {
    const input = { ...sameInput, name: "otro", prizeDescription: "otro", lotteryName: "x" };
    expect(findChangedLockedFields(base, input)).toEqual([]);
  });

  it.each([
    ["eventDate", { eventDate: new Date("2027-01-02T20:00:00Z") }],
    ["selectionMethod", { selectionMethod: "LOTTERY" as const }],
    ["digitCount", { digitCount: 4 }],
    ["maxBuyersPerNumber", { maxBuyersPerNumber: 2 }],
    ["numberPrice", { numberPrice: 3 }],
    ["salesCutoffMinutes", { salesCutoffMinutes: 60 }],
    ["prizeAmount", { prizeAmount: "101" }],
    ["prizeCurrency", { prizeCurrency: "USDC_BEP20" as const }],
  ])("detecta cambio en %s", (field, patch) => {
    expect(findChangedLockedFields(base, { ...sameInput, ...patch })).toEqual([field]);
  });
});
