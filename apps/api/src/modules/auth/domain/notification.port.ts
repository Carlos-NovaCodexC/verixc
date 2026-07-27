export const NOTIFICATION_PORT = Symbol("NotificationPort");

export type SecurityAlertEvent =
  | { type: "BACKUP_CODE_USED"; userEmail: string; occurredAt: Date }
  | { type: "REFRESH_TOKEN_REUSE_DETECTED"; userEmail: string; occurredAt: Date };

export interface NotificationPort {
  sendSecurityAlert(event: SecurityAlertEvent): Promise<void>;
}
