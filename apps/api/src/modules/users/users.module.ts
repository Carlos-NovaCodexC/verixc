import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { USER_REPOSITORY } from "./domain/user.repository";
import { PrismaUserRepository } from "./infrastructure/prisma-user.repository";
import { CreateOperatorUseCase } from "./application/create-operator.use-case";
import { DeactivateOperatorUseCase } from "./application/deactivate-operator.use-case";
import { ListOperatorsUseCase } from "./application/list-operators.use-case";
import { ResetOperatorPasswordUseCase } from "./application/reset-operator-password.use-case";
import { UsersController } from "./presentation/users.controller";

@Module({
  imports: [AuditModule, AuthModule],
  controllers: [UsersController],
  providers: [
    { provide: USER_REPOSITORY, useClass: PrismaUserRepository },
    CreateOperatorUseCase,
    DeactivateOperatorUseCase,
    ListOperatorsUseCase,
    ResetOperatorPasswordUseCase,
  ],
  exports: [USER_REPOSITORY],
})
export class UsersModule {}
