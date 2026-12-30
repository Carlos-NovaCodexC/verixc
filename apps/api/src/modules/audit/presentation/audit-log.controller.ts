import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { ListAuditLogUseCase } from "../application/list-audit-log.use-case";

// Visor del log interno (solo lectura) para el Super Administrador.
@Controller("audit-log")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN)
export class AuditLogController {
  constructor(private readonly listAuditLog: ListAuditLogUseCase) {}

  @Get()
  list(@Query("limit") limit?: string, @Query("before") before?: string, @Query("action") action?: string) {
    return this.listAuditLog.execute({ limit: limit ? Number(limit) : undefined, before, action });
  }
}
