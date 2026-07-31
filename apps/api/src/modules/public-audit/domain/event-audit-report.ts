export interface EventAuditReport {
  id: string;
  eventId: string;
  pdfPath: string;
  pdfSha256: string;
  participantCount: number;
  generatedAt: Date;
}

export interface NewEventAuditReport {
  eventId: string;
  pdfPath: string;
  pdfSha256: string;
  participantCount: number;
}
