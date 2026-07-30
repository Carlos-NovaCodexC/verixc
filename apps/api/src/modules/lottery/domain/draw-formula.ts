import { createHash } from "crypto";

export interface WinningNumberResult {
  winningNumber: string;
  sha256Hash: string;
}

// Fórmula pública y verificable (VERIXC.docx §5/§18): concatenación literal
// de blockHash (formato 0x-prefixed en minúsculas, tal como lo devuelve el
// proveedor RPC) + eventId (UUID como string), sin separador — cualquier
// otro formato de concatenación rompe la verificabilidad independiente por
// terceros, que es el principio central del proyecto ("la transparencia no
// se promete, se verifica"). sha256Hash se devuelve junto al número porque
// es evidencia pública propia (EventDraw.sha256Hash, columna separada),
// no solo un paso intermedio descartable.
export function computeWinningNumber(blockHash: string, eventId: string, digitCount: number): WinningNumberResult {
  const input = blockHash + eventId;
  const sha256Hash = createHash("sha256").update(input).digest("hex");
  const bigIntValue = BigInt("0x" + sha256Hash);
  const modulus = 10n ** BigInt(digitCount);
  const winningNumber = (bigIntValue % modulus).toString().padStart(digitCount, "0");
  return { winningNumber, sha256Hash };
}
