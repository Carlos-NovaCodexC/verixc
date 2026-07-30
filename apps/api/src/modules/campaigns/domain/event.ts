export type EventStatus = "BORRADOR" | "ACTIVA" | "FINALIZADA" | "CANCELADA";
export type SelectionMethod = "BLOCKCHAIN" | "LOTTERY";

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
