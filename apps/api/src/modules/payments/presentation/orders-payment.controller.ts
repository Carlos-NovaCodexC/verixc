import { Public } from "../../auth/presentation/public.decorator";
import { Body, Controller, Get, Headers, Ip, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { Role, TX_HASH_REGEX } from "@verixc/shared";
import { IsIn, IsOptional, IsString, Matches } from "class-validator";
import { SubmitPaymentHashUseCase } from "../application/submit-payment-hash.use-case";
import { ReviewPaymentUseCase } from "../application/review-payment.use-case";
import { GetPaymentStatusUseCase } from "../application/get-payment-status.use-case";

class SubmitPaymentHashDto {
  @IsString() @Matches(TX_HASH_REGEX, { message: "txHash debe ser 0x seguido de 64 caracteres hexadecimales" }) txHash!: string;
}

class ReviewPaymentDto {
  @IsIn(["APROBADA", "RECHAZADA"]) decision!: "APROBADA" | "RECHAZADA";
  @IsOptional() @IsString() note?: string;
}

@Controller("orders")
export class OrdersPaymentController {
  constructor(
    private readonly submitPaymentHash: SubmitPaymentHashUseCase,
    private readonly reviewPayment: ReviewPaymentUseCase,
    private readonly getPaymentStatus: GetPaymentStatusUseCase,
  ) {}

  @Post(":accessToken/payment")
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  submit(
    @Param("accessToken") accessToken: string,
    @Body() dto: SubmitPaymentHashDto,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.submitPaymentHash.execute({ accessToken, txHash: dto.txHash, ip, userAgent });
  }

  @Patch(":id/payment-review")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.OPERATOR)
  review(
    @Param("id") id: string,
    @Body() dto: ReviewPaymentDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.reviewPayment.execute({
      orderId: id, decision: dto.decision, note: dto.note ?? null, actorUserId: actor.id, ip, userAgent,
    });
  }

  @Get(":accessToken/payment")
  @Public()
  getStatus(@Param("accessToken") accessToken: string) {
    return this.getPaymentStatus.execute(accessToken);
  }
}
