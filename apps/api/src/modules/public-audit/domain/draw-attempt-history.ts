export type DrawAttemptAction = "DRAW_NO_WINNER" | "DRAW_PROVIDER_ANOMALY" | "DRAW_RPC_UNAVAILABLE" | "DRAW_COMPLETED" | "MANUAL_DRAW_RECORDED";

export interface DrawAttemptHistoryEntry {
  action: DrawAttemptAction;
  createdAt: Date;
  detail: Record<string, unknown>;
}

export const DRAW_ATTEMPT_HISTORY_REPOSITORY = Symbol("DrawAttemptHistoryRepository");

export interface DrawAttemptHistoryRepository {
  listByEvent(eventId: string): Promise<DrawAttemptHistoryEntry[]>;
}
