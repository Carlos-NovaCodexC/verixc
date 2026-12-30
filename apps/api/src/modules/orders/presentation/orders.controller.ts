import { Public } from "../../auth/presentation/public.decorator";
import { Controller, Get, Param, Patch, UseGuards } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { GetOrderByTokenUseCase } from "../application/get-order-by-token.use-case";
import { CancelOrderUseCase } from "../application/cancel-order.use-case";

@Controller("orders")
export class OrdersController {
  constructor(
    private readonly getOrderByToken: GetOrderByTokenUseCase,
    private readonly cancelOrder: CancelOrderUseCase,
  ) {}

  @Get(":accessToken")
  @Public()
  get(@Param("accessToken") accessToken: string) {
    return this.getOrderByToken.execute(accessToken);
  }

  @Patch(":id/cancel")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.OPERATOR)
  cancel(@Param("id") id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.cancelOrder.execute(id, actor.id);
  }
}
