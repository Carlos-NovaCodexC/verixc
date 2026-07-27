import { Body, Controller, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { CreateOperatorUseCase } from "../application/create-operator.use-case";
import { DeactivateOperatorUseCase } from "../application/deactivate-operator.use-case";

class CreateOperatorDto {
  email!: string;
}

@Controller("users")
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(
    private readonly createOperator: CreateOperatorUseCase,
    private readonly deactivateOperator: DeactivateOperatorUseCase,
  ) {}

  @Post()
  @Roles(Role.SUPER_ADMIN)
  create(@Body() dto: CreateOperatorDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.createOperator.execute({ email: dto.email }, actor.id);
  }

  @Patch(":id/deactivate")
  @Roles(Role.SUPER_ADMIN)
  deactivate(@Param("id") id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.deactivateOperator.execute(id, actor.id);
  }
}
