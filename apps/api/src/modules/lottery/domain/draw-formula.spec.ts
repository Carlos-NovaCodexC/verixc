import { computeWinningNumber } from "./draw-formula";
import { createHash } from "crypto";

describe("computeWinningNumber", () => {
  it("calcula el número ganador concatenando blockHash + eventId, SHA256, módulo, con ceros a la izquierda, y devuelve el digest usado", () => {
    const blockHash = "0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcd";
    const eventId = "event-abc-123";
    const expectedDigest = createHash("sha256").update(blockHash + eventId).digest("hex");
    const expectedNumber = (BigInt("0x" + expectedDigest) % 100n).toString().padStart(2, "0");

    const result = computeWinningNumber(blockHash, eventId, 2);

    expect(result.winningNumber).toBe(expectedNumber);
    expect(result.sha256Hash).toBe(expectedDigest);
  });

  it("respeta digitCount = 3 y 4, con el módulo correspondiente", () => {
    const blockHash = "0xaaaa";
    const eventId = "event-xyz";
    const digest = createHash("sha256").update(blockHash + eventId).digest("hex");
    const bigInt = BigInt("0x" + digest);

    expect(computeWinningNumber(blockHash, eventId, 3).winningNumber).toBe((bigInt % 1000n).toString().padStart(3, "0"));
    expect(computeWinningNumber(blockHash, eventId, 4).winningNumber).toBe((bigInt % 10000n).toString().padStart(4, "0"));
  });

  it("siempre devuelve una cadena de exactamente digitCount dígitos, incluso si el resultado es 0", () => {
    // blockHash + eventId elegidos para que el resultado real sea pequeño no es práctico de
    // forzar a mano — en su lugar se verifica la propiedad general: longitud y solo dígitos.
    const result = computeWinningNumber("0xhash-cualquiera", "evento-cualquiera", 4);
    expect(result.winningNumber).toHaveLength(4);
    expect(result.winningNumber).toMatch(/^\d{4}$/);
  });

  it("es determinístico: mismo blockHash + eventId + digitCount siempre da el mismo resultado", () => {
    const a = computeWinningNumber("0xdeadbeef", "event-1", 3);
    const b = computeWinningNumber("0xdeadbeef", "event-1", 3);
    expect(a).toEqual(b);
  });

  it("distintos eventId con el mismo blockHash dan números distintos (en la inmensa mayoría de los casos)", () => {
    const a = computeWinningNumber("0xdeadbeef", "event-1", 4);
    const b = computeWinningNumber("0xdeadbeef", "event-2", 4);
    expect(a.winningNumber).not.toBe(b.winningNumber);
  });
});
