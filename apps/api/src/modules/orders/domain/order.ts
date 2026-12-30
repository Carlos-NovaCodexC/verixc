export type OrderStatus =
  | "RESERVADA"
  | "PAGO_EN_VERIFICACION"
  | "APROBADA"
  | "RECHAZADA"
  | "EXPIRADA"
  | "CANCELADA"
  | "REQUIERE_REVISION"
  // Congelamiento a T-10 min: no estaba aprobada; queda en la cola de devoluciones.
  | "EXCLUIDA_DEVOLUCION";

export type OrderCurrency = "USDT_BEP20" | "USDC_BEP20";

export interface Order {
  id: string;
  accessToken: string;
  eventId: string;
  publicName: string;
  whatsapp: string;
  telegram: string | null;
  quantity: number;
  unitPrice: number;
  totalValue: number;
  // Monto exacto a pagar (total + firma); null en órdenes anteriores a E5 o sin wallet receptora.
  payableAmount: number | null;
  // Lo pagado de más (texto decimal); null si no hubo.
  excessAmount: string | null;
  currency: OrderCurrency;
  status: OrderStatus;
  expiresAt: Date;
  ip: string | null;
  userAgent: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface OrderNumberEntry {
  number: number;
}

export interface OrderWithNumbers extends Order {
  numbers: OrderNumberEntry[];
}

// Solo las transiciones que este módulo implementa (sistema: expiración; admin:
// cancelación). El resto del grafo de OrderStatus (RESERVADA -> PAGO_EN_VERIFICACION,
// etc.) es responsabilidad de Módulo 4 y se agrega ahí, no se adivina aquí.
const VALID_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  RESERVADA: ["EXPIRADA", "CANCELADA", "EXCLUIDA_DEVOLUCION"],
  PAGO_EN_VERIFICACION: ["EXCLUIDA_DEVOLUCION"],
  APROBADA: [],
  RECHAZADA: ["EXCLUIDA_DEVOLUCION"],
  EXPIRADA: [],
  CANCELADA: [],
  REQUIERE_REVISION: ["EXCLUIDA_DEVOLUCION"],
  EXCLUIDA_DEVOLUCION: [],
};

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

export const HOLDING_ORDER_STATUSES: OrderStatus[] = ["PAGO_EN_VERIFICACION", "APROBADA", "REQUIERE_REVISION"];

export function isHoldingNumber(order: { status: OrderStatus; expiresAt: Date }, now: Date = new Date()): boolean {
  if (HOLDING_ORDER_STATUSES.includes(order.status)) return true;
  return order.status === "RESERVADA" && order.expiresAt.getTime() > now.getTime();
}

export const MAX_NUMBERS_PER_ORDER = 50;

export function validateNumberInRange(number: number, digitCount: number): void {
  const max = 10 ** digitCount;
  if (!Number.isInteger(number) || number < 0 || number >= max) {
    throw new Error(`number debe estar entre 0 y ${max - 1}`);
  }
}

export function validateOrderQuantity(numbers: number[]): void {
  if (numbers.length === 0) {
    throw new Error("la orden debe incluir al menos un número");
  }
  if (numbers.length > MAX_NUMBERS_PER_ORDER) {
    throw new Error(`la orden no puede superar ${MAX_NUMBERS_PER_ORDER} números`);
  }
  if (new Set(numbers).size !== numbers.length) {
    throw new Error("números duplicados en la misma orden");
  }
}

/** Resultado de "Consultar mis números": solo apodo, números y estado (sin contacto). */
export interface OrderLookupResult {
  accessToken: string;
  publicName: string;
  eventName: string;
  campaignName: string;
  status: OrderStatus;
  numbers: number[];
  totalValue: number;
  currency: OrderCurrency;
  createdAt: Date;
  // Solo en eventos ya sorteados.
  outcome: "GANADOR" | "NO_GANADOR" | null;
}
