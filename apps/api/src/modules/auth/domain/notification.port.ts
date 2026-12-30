export const NOTIFICATION_PORT = Symbol("NotificationPort");

export type SecurityAlertEvent =
  | { type: "BACKUP_CODE_USED"; userEmail: string; occurredAt: Date }
  | { type: "REFRESH_TOKEN_REUSE_DETECTED"; userEmail: string; occurredAt: Date }
  // El vigilante de pagos se pausó al llegar al tope mensual de consultas RPC (el pago con hash sigue funcionando).
  | { type: "PAYMENT_WATCHER_PAUSED"; userEmail: string; occurredAt: Date; provider: string; calls: number; cap: number }
  | {
      type: "RECEIVING_WALLET_CHANGED";
      userEmail: string;
      occurredAt: Date;
      eventId: string;
      eventName: string;
      previousAddress: string | null;
      newAddress: string;
    };

export interface NotificationPort {
  sendSecurityAlert(event: SecurityAlertEvent): Promise<void>;
}
