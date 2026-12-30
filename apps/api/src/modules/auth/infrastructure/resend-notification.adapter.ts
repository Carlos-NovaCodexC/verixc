import { Inject, Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { Resend } from "resend";
import { NotificationPort, SecurityAlertEvent } from "../domain/notification.port";

const SUBJECTS: Record<SecurityAlertEvent["type"], string> = {
  BACKUP_CODE_USED: "VERIXC: uso de código de respaldo 2FA",
  REFRESH_TOKEN_REUSE_DETECTED: "VERIXC: reuso de sesión detectado (posible robo)",
  RECEIVING_WALLET_CHANGED: "VERIXC: wallet receptora cambiada en un evento",
  PAYMENT_WATCHER_PAUSED: "VERIXC: revisión automática de pagos pausada por tope de consultas",
};

@Injectable()
export class ResendNotificationAdapter implements NotificationPort, OnModuleInit {
  private readonly logger = new Logger(ResendNotificationAdapter.name);

  constructor(
    @Inject("RESEND_CLIENT") private readonly client: Resend | null,
    @Inject("NOTIFICATION_FROM_EMAIL") private readonly fromEmail: string,
    @Inject("SUPER_ADMIN_ALERT_EMAIL") private readonly toEmail: string,
  ) {}

  onModuleInit(): void {
    if (!this.client) {
      this.logger.warn(
        "RESEND_API_KEY no está configurada: las alertas de seguridad (código de respaldo usado, reuso de sesión, cambio de wallet receptora) NO se enviarán.",
      );
    }
  }

  async sendSecurityAlert(event: SecurityAlertEvent): Promise<void> {
    if (!this.client) {
      console.warn(`RESEND_API_KEY no configurada — alerta de seguridad no enviada: ${event.type} para ${event.userEmail}`);
      return;
    }

    await this.client.emails.send({
      from: this.fromEmail,
      to: this.toEmail,
      subject: SUBJECTS[event.type],
      text: this.buildBody(event),
    });
  }

  private buildBody(event: SecurityAlertEvent): string {
    if (event.type === "RECEIVING_WALLET_CHANGED") {
      return [
        `Cuenta: ${event.userEmail}`,
        `Evento: ${event.eventName} (${event.eventId})`,
        `Wallet anterior: ${event.previousAddress ?? "(sin configurar)"}`,
        `Wallet nueva: ${event.newAddress}`,
        `Momento: ${event.occurredAt.toISOString()}`,
      ].join("\n");
    }
    if (event.type === "PAYMENT_WATCHER_PAUSED") {
      return [
        `La revisión automática de pagos se pausó: el proveedor ${event.provider} llegó a ${event.calls} consultas este mes (tope ${event.cap}).`,
        "El pago pegando el hash de la transacción sigue funcionando. Sube el tope (PAYMENT_WATCHER_MONTHLY_CALL_CAP) o revisa el plan del proveedor para reanudarla.",
        `Momento: ${event.occurredAt.toISOString()}`,
      ].join("\n");
    }
    return `Cuenta: ${event.userEmail}\nEvento: ${event.type}\nMomento: ${event.occurredAt.toISOString()}`;
  }
}
