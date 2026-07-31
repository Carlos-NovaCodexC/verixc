import { Controller, Get, Param } from "@nestjs/common";
import { GetEventAuditDataUseCase } from "../application/get-event-audit-data.use-case";

@Controller("public/audit")
export class PublicAuditController {
  constructor(private readonly getEventAuditData: GetEventAuditDataUseCase) {}

  @Get("events/:eventId")
  getEventAudit(@Param("eventId") eventId: string) {
    return this.getEventAuditData.execute(eventId);
  }
}
