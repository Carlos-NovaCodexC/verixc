import { copy } from "../../shared/copy";

type OrderStatusKey = keyof typeof copy.orders.statusNames;

const TONE: Record<OrderStatusKey, string> = {
  RESERVADA: "bg-surface text-text-secondary",
  PAGO_EN_VERIFICACION: "bg-warning/15 text-warning",
  APROBADA: "bg-success/15 text-success",
  RECHAZADA: "bg-danger/15 text-danger",
  EXPIRADA: "bg-danger/15 text-danger",
  CANCELADA: "bg-danger/15 text-danger",
  REQUIERE_REVISION: "bg-warning/15 text-warning",
  EXCLUIDA_DEVOLUCION: "bg-warning/15 text-warning",
};

export function orderStatusLabel(status: string): string {
  return copy.orders.statusNames[status as OrderStatusKey] ?? status;
}

export function orderStatusClassName(status: string): string {
  return TONE[status as OrderStatusKey] ?? TONE.RESERVADA;
}
