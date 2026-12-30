import { createHash } from "crypto";
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { generateAuditPdf } from "../domain/generate-audit-pdf";
import { EventAuditReport } from "../domain/event-audit-report";
import { EVENT_AUDIT_REPORT_REPOSITORY, EventAuditReportRepository } from "../domain/event-audit-report.repository";
import { PUBLIC_AUDIT_DATA_REPOSITORY, PublicAuditDataRepository } from "../domain/public-audit-data.repository";
import { LocalAuditPdfStorageService } from "../infrastructure/local-audit-pdf-storage.service";

export type EventAuditReportResult =
  | { status: "pendiente_cierre_ventas" }
  | { status: "disponible"; report: EventAuditReport };

@Injectable()
export class GetOrGenerateEventAuditReportUseCase {
  constructor(
    @Inject(EVENT_AUDIT_REPORT_REPOSITORY) private readonly eventAuditReportRepository: EventAuditReportRepository,
    @Inject(PUBLIC_AUDIT_DATA_REPOSITORY) private readonly publicAuditDataRepository: PublicAuditDataRepository,
    private readonly pdfStorage: LocalAuditPdfStorageService,
  ) {}

  async execute(eventId: string): Promise<EventAuditReportResult> {
    const event = await this.publicAuditDataRepository.findEventForAudit(eventId);
    if (!event) throw new NotFoundException("evento no encontrado");

    const cutoffAt = new Date(event.eventDate.getTime() - event.salesCutoffMinutes * 60_000);
    const isAb = event.drawRuleVersion >= 2;
    // Regla A+B: el PDF oficial sale del congelamiento (T-10 min), no del cierre de ventas.
    const freeze = isAb ? await this.publicAuditDataRepository.findFreeze(eventId) : null;
    if (isAb ? !freeze : Date.now() < cutoffAt.getTime()) return { status: "pendiente_cierre_ventas" };

    const existing = await this.eventAuditReportRepository.findByEventId(eventId);
    if (existing) return { status: "disponible", report: existing };

    const participants = isAb
      ? await this.publicAuditDataRepository.listApprovedParticipants(eventId)
      : await this.publicAuditDataRepository.listApprovedParticipantsBeforeCutoff(eventId, cutoffAt);
    const pdfBuffer = await generateAuditPdf({
      campaignName: event.campaignName, eventName: event.eventName, eventDate: event.eventDate,
      selectionMethod: event.selectionMethod, currency: event.currency, numberPrice: event.numberPrice, participants,
      frozen: freeze
        ? {
            numbers: freeze.numbers, numbersSha256: freeze.numbersSha256, digitCount: event.digitCount,
            closeAt: freeze.closeAt, freezeAt: freeze.freezeAt, excludedOrdersCount: freeze.excludedOrdersCount,
          }
        : undefined,
    });
    const pdfSha256 = createHash("sha256").update(pdfBuffer).digest("hex");
    const pdfPath = await this.pdfStorage.saveAuditPdf(eventId, pdfBuffer);

    try {
      const report = await this.eventAuditReportRepository.create({
        eventId, pdfPath, pdfSha256, participantCount: participants.length,
      });
      return { status: "disponible", report };
    } catch {
      // Conflicto de unicidad: otra request ya generó el reporte entre la
      // lectura y esta escritura. Releemos el que la otra llamada ya creó
      // en vez de fallar — defensa en profundidad sobre la condición de
      // carrera de dos requests casi simultáneas tras el cierre de ventas.
      const winner = await this.eventAuditReportRepository.findByEventId(eventId);
      if (!winner) throw new Error("conflicto de unicidad en EventAuditReport sin reporte legible tras reintentar");
      return { status: "disponible", report: winner };
    }
  }
}
