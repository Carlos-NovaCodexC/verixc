import { OrderExportRow } from "./orders-csv";
import { Order, OrderLookupResult, OrderCurrency, OrderStatus, OrderWithNumbers } from "./order";

export const ORDER_REPOSITORY = Symbol("OrderRepository");

export interface ReserveOrderInput {
  eventId: string;
  numbers: number[];
  maxBuyersPerNumber: number;
  publicName: string;
  whatsapp: string;
  telegram: string | null;
  unitPrice: number;
  currency: OrderCurrency;
  expiresAt: Date;
  ip: string | null;
  userAgent: string | null;
}

export type ReserveOrderResult =
  | { status: "created"; order: OrderWithNumbers }
  | { status: "unavailable"; numbers: number[] }
  // No quedó ninguna firma libre para el monto a pagar (demasiadas reservas simultáneas).
  | { status: "busy" };

export interface OrderNumberRow {
  number: number;
  orderStatus: OrderStatus;
  orderExpiresAt: Date;
}

export interface OrderRepository {
  reserveOrder(input: ReserveOrderInput): Promise<ReserveOrderResult>;
  findById(id: string): Promise<OrderWithNumbers | null>;
  findByAccessToken(accessToken: string): Promise<OrderWithNumbers | null>;
  listByEvent(eventId: string): Promise<Order[]>;
  existsByEvent(eventId: string): Promise<boolean>;
  existsApprovedByEvent(eventId: string): Promise<boolean>;
  findApprovedByEventAndNumber(eventId: string, number: number): Promise<Order[]>;
  updateStatus(id: string, status: OrderStatus): Promise<Order>;
  listNumbersByEvent(eventId: string): Promise<OrderNumberRow[]>;
  findExpiredReserved(now: Date): Promise<Order[]>;
  /** Todas las órdenes del evento con números y hash de pago, para exportar. */
  listForExport(eventId: string): Promise<OrderExportRow[]>;
  /** Órdenes de ese WhatsApp (solo dígitos) cuyo hash de pago termina en `hashTail` (minúsculas). */
  findByContactAndHashTail(whatsappDigits: string, hashTail: string): Promise<OrderLookupResult[]>;
}
