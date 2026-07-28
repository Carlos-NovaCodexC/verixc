import { Body, Controller, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { IsEmail } from "class-validator";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { CreateOperatorUseCase } from "../application/create-operator.use-case";
import { DeactivateOperatorUseCase } from "../application/deactivate-operator.use-case";
import { ListOperatorsUseCase } from "../application/list-operators.use-case";
import { ResetOperatorPasswordUseCase } from "../application/reset-operator-password.use-case";

class CreateOperatorDto {
  @IsEmail()
  email!: string;
}

@Controller("users")
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(
    private readonly createOperator: CreateOperatorUseCase,
    private readonly deactivateOperator: DeactivateOperatorUseCase,
    private readonly listOperators: ListOperatorsUseCase,
    private readonly resetOperatorPassword: ResetOperatorPasswordUseCase,
  ) {}

  @Get()
  @Roles(Role.SUPER_ADMIN)
  list() {
    return this.listOperators.execute();
  }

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

  @Post(":id/reset-password")
  @Roles(Role.SUPER_ADMIN)
  resetPassword(@Param("id") id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.resetOperatorPassword.execute(id, actor.id);
  }
}
