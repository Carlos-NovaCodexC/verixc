import { Inject, Injectable } from "@nestjs/common";
import { PAYMENT_WATCHER_REPOSITORY, PaymentWatcherRepository } from "../domain/payment-watcher.repository";

@Injectable()
export class ListOrphanTransfersUseCase {
  constructor(@Inject(PAYMENT_WATCHER_REPOSITORY) private readonly repository: PaymentWatcherRepository) {}

  /** Transferencias recibidas que no se pudieron asociar a una orden (monto distinto, pago tardío, etc.). */
  async execute() {
    const rows = await this.repository.listOrphans(200);
    return rows.map((r) => ({ ...r, blockNumber: r.blockNumber.toString() }));
  }
}

@Injectable()
export class GetWatcherStatusUseCase {
  constructor(@Inject(PAYMENT_WATCHER_REPOSITORY) private readonly repository: PaymentWatcherRepository) {}

  async execute(now: Date = new Date()) {
    const month = now.toISOString().slice(0, 7);
    const cap = Number(process.env.PAYMENT_WATCHER_MONTHLY_CALL_CAP) > 0 ? Number(process.env.PAYMENT_WATCHER_MONTHLY_CALL_CAP) : 1_000_000;
    const usage = await this.repository.getUsage(month);
    return {
      month, monthlyCallCap: cap,
      usage: usage.map((u) => ({ provider: u.provider, calls: u.calls })),
      paused: usage.some((u) => u.calls >= cap),
    };
  }
}
