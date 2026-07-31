import { Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import { join } from "path";

@Injectable()
export class LocalAuditPdfStorageService {
  async saveAuditPdf(eventId: string, buffer: Buffer): Promise<string> {
    const uploadsRoot = join(process.cwd(), process.env.UPLOADS_DIR ?? "uploads", "events");
    const dir = join(uploadsRoot, eventId, "audit-reports");
    await mkdir(dir, { recursive: true });
    const filename = `${randomUUID()}.pdf`;
    await writeFile(join(dir, filename), buffer);
    return `/uploads/events/${eventId}/audit-reports/${filename}`;
  }
}
