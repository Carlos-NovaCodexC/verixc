import { Body, Controller, Post, UseGuards } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { CreateOperatorUseCase } from "../application/create-operator.use-case";

class CreateOperatorDto {
  email!: string;
}

@Controller("users")
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(private readonly createOperator: CreateOperatorUseCase) {}

  @Post()
  @Roles(Role.SUPER_ADMIN)
  create(@Body() dto: CreateOperatorDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.createOperator.execute({ email: dto.email }, actor.id);
  }
}
