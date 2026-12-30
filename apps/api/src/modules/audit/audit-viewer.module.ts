import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AuditModule } from "./audit.module";
import { ListAuditLogUseCase } from "./application/list-audit-log.use-case";
import { AuditLogController } from "./presentation/audit-log.controller";

@Module({
  imports: [AuditModule, AuthModule],
  controllers: [AuditLogController],
  providers: [ListAuditLogUseCase],
})
export class AuditViewerModule {}
