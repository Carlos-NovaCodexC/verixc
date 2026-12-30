import { BadRequestException } from "@nestjs/common";

// Debe coincidir con MIN_SALES_CUTOFF_MINUTES de lottery/domain/draw-rule-ab.ts.
const MIN_SALES_CUTOFF_MINUTES = 60;

export type EventStatus = "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";
export type SelectionMethod = "BLOCKCHAIN" | "LOTTERY";
export type PrizeCurrency = "USDT_BEP20" | "USDC_BEP20";

export interface Event {
  id: string;
  campaignId: string;
  name: string;
  prizeDescription: string;
  eventDate: Date;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
  numberPrice: number;
  salesCutoffMinutes: number;
  receivingWalletAddress: string | null;
  lotteryName: string | null;
  // Monto como string decimal exacto (nunca float); null solo en eventos anteriores a E2.
  prizeAmount: string | null;
  prizeCurrency: PrizeCurrency | null;
  drawRuleVersion: number;
  status: EventStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewEvent {
  campaignId: string;
  name: string;
  prizeDescription: string;
  eventDate: Date;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
  numberPrice: number;
  salesCutoffMinutes: number;
  lotteryName: string | null;
  prizeAmount: string;
  prizeCurrency: PrizeCurrency;
  drawRuleVersion: number;
}

export interface UpdatableEventFields {
  name: string;
  prizeDescription: string;
  eventDate: Date;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
  numberPrice: number;
  salesCutoffMinutes: number;
  lotteryName: string | null;
  prizeAmount: string;
  prizeCurrency: PrizeCurrency;
  status: EventStatus;
}

const VALID_TRANSITIONS: Record<EventStatus, EventStatus[]> = {
  BORRADOR: ["ACTIVA", "CANCELADA"],
  ACTIVA: ["FINALIZADA", "CANCELADA"],
  FINALIZADA: [],
  CANCELADA: [],
};

export function canTransitionEventStatus(from: EventStatus, to: EventStatus): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

const VALID_DIGIT_COUNTS = [2, 3, 4];

export function validateDigitCount(digitCount: number): void {
  if (!VALID_DIGIT_COUNTS.includes(digitCount)) {
    throw new Error("digitCount debe ser 2, 3 o 4");
  }
}

export function validateMaxBuyersPerNumber(value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error("maxBuyersPerNumber debe ser un entero positivo");
  }
}

/**
 * Campos que quedan bloqueados desde la primera orden aprobada (decisiones-2026-12 §4):
 * cambiarlos afectaría a quien ya pagó bajo otras condiciones.
 */
export const LOCKED_EVENT_FIELDS = [
  "eventDate", "selectionMethod", "digitCount", "maxBuyersPerNumber", "numberPrice",
  "salesCutoffMinutes", "prizeAmount", "prizeCurrency",
] as const;
export type LockedEventField = (typeof LOCKED_EVENT_FIELDS)[number];

function normalizeDecimal(value: string | number | null): string | null {
  if (value === null || value === undefined) return null;
  const [int, frac = ""] = String(value).split(".");
  const trimmedFrac = frac.replace(/0+$/, "");
  return trimmedFrac ? `${int.replace(/^0+(?=\d)/, "")}.${trimmedFrac}` : int.replace(/^0+(?=\d)/, "");
}

export function findChangedLockedFields(
  existing: Event,
  input: {
    eventDate: Date; selectionMethod: SelectionMethod; digitCount: number; maxBuyersPerNumber: number;
    numberPrice: number; salesCutoffMinutes: number; prizeAmount: string | null; prizeCurrency: PrizeCurrency | null;
  },
): LockedEventField[] {
  return LOCKED_EVENT_FIELDS.filter((field) => {
    const a = existing[field];
    const b = (input as Record<string, unknown>)[field];
    if (field === "eventDate") return new Date(a as Date).getTime() !== new Date(b as Date).getTime();
    if (field === "prizeAmount" || field === "numberPrice") {
      return normalizeDecimal(a as string | number | null) !== normalizeDecimal(b as string | number | null);
    }
    return a !== b;
  });
}

/** Regla A+B: el cierre de ventas debe ser al menos 60 min antes del sorteo (docs/decisiones-2026-12.md §3). */
export function validateSalesCutoffMinutes(salesCutoffMinutes: number): void {
  if (!Number.isInteger(salesCutoffMinutes) || salesCutoffMinutes < MIN_SALES_CUTOFF_MINUTES) {
    throw new BadRequestException(`el cierre de ventas debe ser de al menos ${MIN_SALES_CUTOFF_MINUTES} minutos antes del sorteo`);
  }
}
