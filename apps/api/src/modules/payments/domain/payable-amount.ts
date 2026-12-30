import Decimal from "decimal.js";

const SIGNATURE_UNIT = new Decimal("0.0001");
const NORMAL_MAX = 99; // 0.0001 .. 0.0099
const EXTENDED_MAX = 999; // 0.0001 .. 0.0999 (solo si el rango normal está agotado)

/**
 * Monto único a pagar: total + "firma" de 4 decimales que ninguna otra orden abierta (misma wallet receptora y
 * token) tiene. Así el vigilante puede asociar una transferencia entrante con UNA sola orden.
 * Devuelve null si no queda ninguna firma libre.
 */
export function pickPayableAmount(total: string, taken: ReadonlySet<string>, random: () => number): string | null {
  const base = new Decimal(total);
  const format = (units: number) => base.plus(SIGNATURE_UNIT.times(units)).toFixed(4);

  for (const [from, to] of [[1, NORMAL_MAX], [NORMAL_MAX + 1, EXTENDED_MAX]] as const) {
    const free: number[] = [];
    for (let u = from; u <= to; u++) if (!taken.has(format(u))) free.push(u);
    if (free.length > 0) return format(free[Math.min(free.length - 1, Math.floor(random() * free.length))]);
  }
  return null;
}

/** Excedente pagado (null si no hay): lo recibido por encima del monto a pagar (o del total si la orden no tiene firma). */
export function computeExcess(received: string, payableAmount: string | null, total: string): string | null {
  const reference = new Decimal(payableAmount ?? total);
  const excess = new Decimal(received).minus(reference);
  return excess.greaterThan(0) ? excess.toString() : null;
}
