import { Injectable } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { ExpireOrdersUseCase } from "../application/expire-orders.use-case";

@Injectable()
export class ExpireOrdersScheduler {
  constructor(private readonly expireOrders: ExpireOrdersUseCase) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async sweep(): Promise<void> {
    await this.expireOrders.execute();
  }
}
