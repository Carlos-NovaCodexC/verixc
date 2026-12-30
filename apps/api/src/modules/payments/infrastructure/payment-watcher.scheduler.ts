import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { ReconcileIncomingTransfersUseCase } from "../application/reconcile-incoming-transfers.use-case";

/** Cada 15 segundos concilia las transferencias entrantes con las órdenes abiertas. */
@Injectable()
export class PaymentWatcherScheduler {
  private readonly logger = new Logger(PaymentWatcherScheduler.name);
  private running = false;

  constructor(private readonly reconcile: ReconcileIncomingTransfersUseCase) {}

  isEnabled(): boolean {
    return process.env.NODE_ENV !== "test" && process.env.PAYMENT_WATCHER_ENABLED !== "false";
  }

  @Cron("*/15 * * * * *")
  async sweep(): Promise<void> {
    if (!this.isEnabled() || this.running) return; // sin ciclos solapados
    this.running = true;
    try {
      await this.reconcile.execute();
    } catch (error) {
      this.logger.error(`Error en el vigilante de pagos: ${String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
