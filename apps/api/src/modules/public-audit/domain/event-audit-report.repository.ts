import { EventAuditReport, NewEventAuditReport } from "./event-audit-report";

export const EVENT_AUDIT_REPORT_REPOSITORY = Symbol("EventAuditReportRepository");

export interface EventAuditReportRepository {
  findByEventId(eventId: string): Promise<EventAuditReport | null>;
  findByPdfSha256(pdfSha256: string): Promise<EventAuditReport | null>;
  create(input: NewEventAuditReport): Promise<EventAuditReport>;
}
