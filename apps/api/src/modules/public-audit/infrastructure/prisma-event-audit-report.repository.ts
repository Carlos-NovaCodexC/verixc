import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { EventAuditReport, NewEventAuditReport } from "../domain/event-audit-report";
import { EventAuditReportRepository } from "../domain/event-audit-report.repository";

@Injectable()
export class PrismaEventAuditReportRepository implements EventAuditReportRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findByEventId(eventId: string): Promise<EventAuditReport | null> {
    return this.prisma.eventAuditReport.findUnique({ where: { eventId } });
  }

  async findByPdfSha256(pdfSha256: string): Promise<EventAuditReport | null> {
    return this.prisma.eventAuditReport.findUnique({ where: { pdfSha256 } });
  }

  async create(input: NewEventAuditReport): Promise<EventAuditReport> {
    return this.prisma.eventAuditReport.create({ data: input });
  }
}
