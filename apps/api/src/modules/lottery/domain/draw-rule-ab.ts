import { createHash } from "crypto";

/** Minutos antes del sorteo en que se congela la lista (decisiones-2026-12 §3). */
export const FREEZE_MINUTES_BEFORE_DRAW = 10;
/** Corte mínimo de ventas, en minutos antes del sorteo (decisiones-2026-12 §3). */
export const MIN_SALES_CUTOFF_MINUTES = 60;

export function computeSalesTimeline(drawTime: Date, salesCutoffMinutes: number): { closeAt: Date; freezeAt: Date } {
  return {
    closeAt: new Date(drawTime.getTime() - salesCutoffMinutes * 60_000),
    freezeAt: new Date(drawTime.getTime() - FREEZE_MINUTES_BEFORE_DRAW * 60_000),
  };
}

/**
 * Regla B: índice = SHA256(blockHash + eventId) mod N, con la concatenación literal
 * (hash del bloque 0x-prefijado en minúsculas + eventId como texto, sin separador).
 */
export function computeWinnerIndex(blockHash: string, eventId: string, soldNumbersCount: number): { sha256Hash: string; index: number } {
  if (!Number.isInteger(soldNumbersCount) || soldNumbersCount < 1) {
    throw new Error("N (números vendidos) debe ser un entero >= 1");
  }
  const sha256Hash = createHash("sha256").update(blockHash.toLowerCase() + eventId).digest("hex");
  const index = Number(BigInt("0x" + sha256Hash) % BigInt(soldNumbersCount));
  return { sha256Hash, index };
}

function assertStrictlyAscending(numbers: readonly number[]): void {
  for (let i = 1; i < numbers.length; i++) {
    if (!(numbers[i] > numbers[i - 1])) throw new Error("la lista congelada debe estar ordenada de menor a mayor y sin repetidos");
  }
}

/** El ganador es el número en la posición `index` (base 0) de la lista congelada. */
export function selectWinningNumber(frozenNumbers: readonly number[], index: number, digitCount: number): string {
  if (frozenNumbers.length === 0) throw new Error("la lista congelada está vacía");
  assertStrictlyAscending(frozenNumbers);
  if (!Number.isInteger(index) || index < 0 || index >= frozenNumbers.length) throw new Error("índice fuera de rango");
  return String(frozenNumbers[index]).padStart(digitCount, "0");
}

/** Huella pública de la lista congelada: SHA256 de "n1,n2,...,nN" (orden ascendente). */
export function hashFrozenNumbers(frozenNumbers: readonly number[]): string {
  return createHash("sha256").update(frozenNumbers.join(",")).digest("hex");
}

/**
 * Regla A: el primer bloque (número más bajo) con timestamp >= T. Búsqueda binaria sobre
 * [1, latest]; devuelve null si ni el bloque `latest` alcanza T todavía.
 * `getTimestamp` debe ser creciente con el número de bloque (cierto en BSC).
 */
export async function findFirstBlockAtOrAfter(
  targetTimestamp: number,
  latest: number,
  getTimestamp: (blockNumber: number) => Promise<number>,
): Promise<number | null> {
  if ((await getTimestamp(latest)) < targetTimestamp) return null;
  let lo = 1;
  let hi = latest;
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if ((await getTimestamp(mid)) >= targetTimestamp) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
