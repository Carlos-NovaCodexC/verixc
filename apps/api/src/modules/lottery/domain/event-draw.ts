import { SelectionMethod } from "../../campaigns/domain/event";

export type EventDrawStatus = "PENDIENTE" | "SIN_GANADOR_REINTENTANDO" | "COMPLETADO";

export interface EventDrawWinnerView {
  orderId: string;
  publicName: string;
}

export interface EventDraw {
  id: string;
  eventId: string;
  method: SelectionMethod;
  status: EventDrawStatus;
  winningNumber: string | null;
  blockNumber: string | null; // BigInt convertido a string en el repositorio — nunca BigInt fuera de infra
  blockHash: string | null;
  sha256Hash: string | null;
  attemptCount: number;
  nextAttemptAt: Date | null;
  lotteryName: string | null;
  officialUrl: string | null;
  screenshotUrl: string | null;
  enteredByUserId: string | null;
  winnerIndex: number | null;
  soldNumbersCount: number | null;
  drawnAt: Date | null;
  winners: EventDrawWinnerView[];
}

export interface CompleteDrawInput {
  winningNumber: string;
  blockNumber: bigint | null;
  blockHash: string | null;
  sha256Hash: string | null;
  lotteryName: string | null;
  officialUrl: string | null;
  screenshotUrl: string | null;
  enteredByUserId: string | null;
  winnerOrderIds: string[];
  // Regla A+B
  winnerIndex?: number | null;
  soldNumbersCount?: number | null;
  blockTimestamp?: Date | null;
  blockFinalized?: boolean | null;
  crossChecked?: boolean | null;
}

export interface FailedAttemptEvidence {
  blockNumber: bigint;
  blockHash: string;
  computedNumber: string;
}
