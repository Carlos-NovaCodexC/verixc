import { createHash } from "crypto";
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { EVENT_AUDIT_REPORT_REPOSITORY, EventAuditReportRepository } from "../domain/event-audit-report.repository";
import { PUBLIC_AUDIT_DATA_REPOSITORY, PublicAuditDataRepository } from "../domain/public-audit-data.repository";

export type VerifyPdfIntegrityResult =
  | { authentic: true; eventId: string; campaignName: string; eventName: string; generatedAt: string; participantCount: number }
  | { authentic: false };

@Injectable()
export class VerifyPdfIntegrityUseCase {
  constructor(
    @Inject(EVENT_AUDIT_REPORT_REPOSITORY) private readonly eventAuditReportRepository: EventAuditReportRepository,
    @Inject(PUBLIC_AUDIT_DATA_REPOSITORY) private readonly publicAuditDataRepository: PublicAuditDataRepository,
  ) {}

  async execute(buffer: Buffer): Promise<VerifyPdfIntegrityResult> {
    // Un archivo vacío no es "un documento que no coincide" — es una entrada
    // inválida. Se rechaza explícitamente ANTES de calcular hash o consultar
    // la base, en vez de dejarlo fluir como una búsqueda normal que "casi
    // con certeza" no encontraría coincidencia (spec §6.2).
    if (buffer.length === 0) throw new BadRequestException("el archivo está vacío");

    // Se hashea el buffer crudo tal cual, sin parsear ni reprocesar el PDF
    // de ninguna forma — cualquier reprocesamiento introduciría riesgo real
    // de falso positivo/negativo (spec §6.1).
    const pdfSha256 = createHash("sha256").update(buffer).digest("hex");

    const report = await this.eventAuditReportRepository.findByPdfSha256(pdfSha256);
    if (!report) return { authentic: false };

    const event = await this.publicAuditDataRepository.findEventForAudit(report.eventId);
    if (!event) return { authentic: false };

    return {
      authentic: true, eventId: report.eventId, campaignName: event.campaignName, eventName: event.eventName,
      generatedAt: report.generatedAt.toISOString(), participantCount: report.participantCount,
    };
  }
}
