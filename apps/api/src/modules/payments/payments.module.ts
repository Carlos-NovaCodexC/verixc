import { Module } from "@nestjs/common";
import { ethers } from "ethers";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { CampaignsModule } from "../campaigns/campaigns.module";
import { OrdersModule } from "../orders/orders.module";
import { UsersModule } from "../users/users.module";
import { PAYMENT_WATCHER_REPOSITORY } from "./domain/payment-watcher.repository";
import { PrismaPaymentWatcherRepository } from "./infrastructure/prisma-payment-watcher.repository";
import { PaymentWatcherScheduler } from "./infrastructure/payment-watcher.scheduler";
import { ReconcileIncomingTransfersUseCase } from "./application/reconcile-incoming-transfers.use-case";
import { GetWatcherStatusUseCase, ListOrphanTransfersUseCase } from "./application/payment-watcher-admin.use-cases";
import { PAYMENT_REPOSITORY } from "./domain/payment.repository";
import { PrismaPaymentRepository } from "./infrastructure/prisma-payment.repository";
import { EthersBscProviderClient } from "./infrastructure/bsc-provider.client";
import { ANKR_PROVIDER_CLIENT, CHAINSTACK_PROVIDER_CLIENT, BscRpcClient } from "./infrastructure/bsc-rpc.client";
import { SubmitPaymentHashUseCase } from "./application/submit-payment-hash.use-case";
import { ReviewPaymentUseCase } from "./application/review-payment.use-case";
import { ListPaymentReviewQueueUseCase, ListRefundQueueUseCase } from "./application/list-payment-review-queue.use-case";
import { GetPaymentStatusUseCase } from "./application/get-payment-status.use-case";
import { OrdersPaymentController } from "./presentation/orders-payment.controller";
import { PaymentsReviewController } from "./presentation/payments-review.controller";

@Module({
  imports: [AuditModule, AuthModule, CampaignsModule, OrdersModule, UsersModule],
  controllers: [OrdersPaymentController, PaymentsReviewController],
  providers: [
    { provide: PAYMENT_REPOSITORY, useClass: PrismaPaymentRepository },
    {
      // `|| "http://localhost:8545"`: `BSC_RPC_ANKR_URL` está vacía por
      // defecto hasta el checkpoint (Tarea 6/16). `ethers.JsonRpcProvider`
      // no conecta al construirse (es perezoso), pero SÍ valida que el
      // string sea una URL sintácticamente válida en el constructor — una
      // cadena vacía lanza sincrónicamente y tumbaría el arranque de toda
      // la app en las Tareas 11-15. Este fallback nunca se marca realmente
      // (ningún test automatizado hace una llamada RPC real, ver
      // Restricciones Globales), solo evita el crash de arranque.
      provide: ANKR_PROVIDER_CLIENT,
      useFactory: () => new EthersBscProviderClient(new ethers.JsonRpcProvider(process.env.BSC_RPC_ANKR_URL || "http://localhost:8545")),
    },
    {
      provide: CHAINSTACK_PROVIDER_CLIENT,
      useFactory: () => new EthersBscProviderClient(new ethers.JsonRpcProvider(process.env.BSC_RPC_CHAINSTACK_URL || "http://localhost:8545")),
    },
    BscRpcClient,
    { provide: PAYMENT_WATCHER_REPOSITORY, useClass: PrismaPaymentWatcherRepository },
    PaymentWatcherScheduler,
    ReconcileIncomingTransfersUseCase,
    ListOrphanTransfersUseCase,
    GetWatcherStatusUseCase,
    SubmitPaymentHashUseCase,
    ReviewPaymentUseCase,
    ListPaymentReviewQueueUseCase,
    ListRefundQueueUseCase,
    GetPaymentStatusUseCase,
  ],
  exports: [BscRpcClient],
})
export class PaymentsModule {}
