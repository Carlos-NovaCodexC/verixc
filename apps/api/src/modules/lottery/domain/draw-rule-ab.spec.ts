import { createHash } from "crypto";
import {
  computeWinnerIndex, selectWinningNumber, hashFrozenNumbers, findFirstBlockAtOrAfter, computeSalesTimeline,
} from "./draw-rule-ab";

describe("computeWinnerIndex (regla B)", () => {
  const blockHash = "0x" + "ab".repeat(32);
  const eventId = "11111111-2222-3333-4444-555555555555";

  it("índice = SHA256(blockHash + eventId) mod N, recalculable a mano", () => {
    const sha = createHash("sha256").update(blockHash + eventId).digest("hex");
    const { sha256Hash, index } = computeWinnerIndex(blockHash, eventId, 7);
    expect(sha256Hash).toBe(sha);
    expect(index).toBe(Number(BigInt("0x" + sha) % 7n));
  });

  it("normaliza el hash del bloque a minúsculas (mismo resultado con mayúsculas)", () => {
    const upper = "0x" + "AB".repeat(32);
    expect(computeWinnerIndex(upper, eventId, 10)).toEqual(computeWinnerIndex(blockHash, eventId, 10));
  });

  it("con N=1 siempre es 0, y el índice está siempre en [0, N)", () => {
    expect(computeWinnerIndex(blockHash, eventId, 1).index).toBe(0);
    for (let n = 1; n < 200; n++) {
      const { index } = computeWinnerIndex(blockHash, eventId, n);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(n);
    }
  });

  it("rechaza N inválido (0, negativo o no entero)", () => {
    expect(() => computeWinnerIndex(blockHash, eventId, 0)).toThrow();
    expect(() => computeWinnerIndex(blockHash, eventId, -1)).toThrow();
    expect(() => computeWinnerIndex(blockHash, eventId, 1.5)).toThrow();
  });
});

describe("selectWinningNumber", () => {
  it("devuelve el número en la posición (base 0) de la lista ordenada, con ceros a la izquierda", () => {
    expect(selectWinningNumber([3, 17, 42, 99], 2, 3)).toBe("042");
    expect(selectWinningNumber([3, 17, 42, 99], 0, 2)).toBe("03");
  });

  it("rechaza listas desordenadas, duplicadas o índices fuera de rango", () => {
    expect(() => selectWinningNumber([5, 3], 0, 2)).toThrow();
    expect(() => selectWinningNumber([3, 3], 0, 2)).toThrow();
    expect(() => selectWinningNumber([3, 4], 2, 2)).toThrow();
    expect(() => selectWinningNumber([], 0, 2)).toThrow();
  });
});

describe("hashFrozenNumbers", () => {
  it("es el SHA256 de los números separados por coma, en orden", () => {
    expect(hashFrozenNumbers([1, 5, 30])).toBe(createHash("sha256").update("1,5,30").digest("hex"));
  });
});

describe("findFirstBlockAtOrAfter (regla A)", () => {
  // Bloques 1..1000 con timestamp = 1000 + 3*n (estrictamente creciente).
  const ts = async (n: number) => 1000 + 3 * n;

  it("encuentra el primer bloque cuyo timestamp es >= T", async () => {
    // T = 1000 + 3*250 exacto -> bloque 250
    expect(await findFirstBlockAtOrAfter(1000 + 3 * 250, 1000, ts)).toBe(250);
    // T entre bloques 250 (1750) y 251 (1753) -> 251
    expect(await findFirstBlockAtOrAfter(1751, 1000, ts)).toBe(251);
    expect(await findFirstBlockAtOrAfter(1753, 1000, ts)).toBe(251);
  });

  it("T anterior al primer bloque -> bloque 1; T posterior al último -> null (aún no existe)", async () => {
    expect(await findFirstBlockAtOrAfter(0, 1000, ts)).toBe(1);
    expect(await findFirstBlockAtOrAfter(1000 + 3 * 1000 + 1, 1000, ts)).toBeNull();
  });

  it("usa pocas consultas (búsqueda binaria)", async () => {
    const calls = jest.fn(ts);
    await findFirstBlockAtOrAfter(1000 + 3 * 777, 50_000_000, async (n) => calls(n));
    expect(calls.mock.calls.length).toBeLessThan(40);
  });
});

describe("computeSalesTimeline", () => {
  it("cierre = T - corte, congelamiento = T - 10 min", () => {
    const t = new Date("2027-01-01T20:00:00Z");
    const { closeAt, freezeAt } = computeSalesTimeline(t, 90);
    expect(closeAt.toISOString()).toBe("2027-01-01T18:30:00.000Z");
    expect(freezeAt.toISOString()).toBe("2027-01-01T19:50:00.000Z");
  });
});
