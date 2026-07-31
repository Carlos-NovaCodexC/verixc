import { BadRequestException, Controller, Get, Param, Post, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { memoryStorage } from "multer";
import { GetEventAuditDataUseCase } from "../application/get-event-audit-data.use-case";
import { VerifyPdfIntegrityUseCase } from "../application/verify-pdf-integrity.use-case";

@Controller("public/audit")
export class PublicAuditController {
  constructor(
    private readonly getEventAuditData: GetEventAuditDataUseCase,
    private readonly verifyPdfIntegrity: VerifyPdfIntegrityUseCase,
  ) {}

  @Get("events/:eventId")
  getEventAudit(@Param("eventId") eventId: string) {
    return this.getEventAuditData.execute(eventId);
  }

  @Post("verify-pdf")
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 3, ttl: 300_000 } })
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }))
  verifyPdf(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException("el archivo es requerido");
    return this.verifyPdfIntegrity.execute(file.buffer);
  }
}
