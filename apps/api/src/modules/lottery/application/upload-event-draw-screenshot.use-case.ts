import { Inject, Injectable, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { LocalImageStorageService } from "../../campaigns/infrastructure/local-image-storage.service";

const MAX_SCREENSHOT_BYTES = 2 * 1024 * 1024;

@Injectable()
export class UploadEventDrawScreenshotUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    private readonly imageStorage: LocalImageStorageService,
  ) {}

  async execute(eventId: string, fileBuffer: Buffer): Promise<{ screenshotUrl: string }> {
    const event = await this.eventRepository.findById(eventId);
    if (!event) throw new NotFoundException("evento no encontrado");
    if (fileBuffer.length > MAX_SCREENSHOT_BYTES) {
      throw new PayloadTooLargeException("la captura no puede superar 2MB");
    }

    const screenshotUrl = await this.imageStorage.saveEventDrawScreenshot(eventId, fileBuffer);
    return { screenshotUrl };
  }
}
