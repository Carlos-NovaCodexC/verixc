import { Controller, Get, UseGuards } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { ListPaymentReviewQueueUseCase } from "../application/list-payment-review-queue.use-case";

@Controller("payments")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.OPERATOR)
export class PaymentsReviewController {
  constructor(private readonly listPaymentReviewQueue: ListPaymentReviewQueueUseCase) {}

  @Get("review-queue")
  list() {
    return this.listPaymentReviewQueue.execute();
  }
}
