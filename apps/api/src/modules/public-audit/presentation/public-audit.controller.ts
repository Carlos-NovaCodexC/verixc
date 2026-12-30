import { Public } from "../../auth/presentation/public.decorator";
import { BadRequestException, Controller, Get, Param, Post, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Throttle } from "@nestjs/throttler";
import { memoryStorage } from "multer";
import { GetEventAuditDataUseCase } from "../application/get-event-audit-data.use-case";
import { VerifyPdfIntegrityUseCase } from "../application/verify-pdf-integrity.use-case";

@Controller("public/audit")
@Public()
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
  @Throttle({ default: { limit: 3, ttl: 300_000 } })
  @UseInterceptors(FileInterceptor("file", { storage: memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }))
  verifyPdf(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException("el archivo es requerido");
    return this.verifyPdfIntegrity.execute(file.buffer);
  }
}
