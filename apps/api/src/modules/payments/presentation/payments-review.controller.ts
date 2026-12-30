import { Controller, Get, UseGuards } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { GetWatcherStatusUseCase, ListOrphanTransfersUseCase } from "../application/payment-watcher-admin.use-cases";
import { ListPaymentReviewQueueUseCase, ListRefundQueueUseCase } from "../application/list-payment-review-queue.use-case";

@Controller("payments")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.OPERATOR)
export class PaymentsReviewController {
  constructor(
    private readonly listPaymentReviewQueue: ListPaymentReviewQueueUseCase,
    private readonly listRefundQueue: ListRefundQueueUseCase,
    private readonly listOrphanTransfers: ListOrphanTransfersUseCase,
    private readonly getWatcherStatus: GetWatcherStatusUseCase,
  ) {}

  @Get("review-queue")
  list() {
    return this.listPaymentReviewQueue.execute();
  }

  // Cola de devoluciones: órdenes excluidas en el congelamiento (decisiones-2026-12 §3).
  @Get("refund-queue")
  listRefunds() {
    return this.listRefundQueue.execute();
  }

  // Transferencias entrantes sin orden asociada (monto distinto, pago tardío…): el operador decide (p. ej. devolver).
  @Get("incoming-transfers/orphans")
  listOrphans() {
    return this.listOrphanTransfers.execute();
  }

  // Estado de la revisión automática: consultas del mes por proveedor y si está pausada por el tope.
  @Get("watcher/status")
  watcherStatus() {
    return this.getWatcherStatus.execute();
  }
}
