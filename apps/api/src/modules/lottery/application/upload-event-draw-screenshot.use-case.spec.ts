import { NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { LocalImageStorageService } from "../../campaigns/infrastructure/local-image-storage.service";
import { UploadEventDrawScreenshotUseCase } from "./upload-event-draw-screenshot.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "LOTTERY" as const, digitCount: 2,
  maxBuyersPerNumber: 3, numberPrice: 1, salesCutoffMinutes: 120, receivingWalletAddress: null,
  lotteryName: null, status: "ACTIVA" as const, createdAt: new Date(), updatedAt: new Date(),
};

function makeDeps() {
  const eventRepository = {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent), listByCampaign: jest.fn(),
    update: jest.fn(), updateReceivingWalletAddress: jest.fn(), findDueForBlockchainDraw: jest.fn(),
    delete: jest.fn(),
  } as jest.Mocked<EventRepository>;
  const imageStorage = {
    saveEventDrawScreenshot: jest.fn().mockResolvedValue("/uploads/events/event-1/draw-screenshots/x.webp"),
  } as unknown as LocalImageStorageService;
  return { eventRepository, imageStorage };
}

describe("UploadEventDrawScreenshotUseCase", () => {
  it("guarda la captura y devuelve screenshotUrl", async () => {
    const { eventRepository, imageStorage } = makeDeps();
    const useCase = new UploadEventDrawScreenshotUseCase(eventRepository, imageStorage);

    const result = await useCase.execute("event-1", Buffer.from("fake-image-bytes"));

    expect(result).toEqual({ screenshotUrl: "/uploads/events/event-1/draw-screenshots/x.webp" });
    expect(imageStorage.saveEventDrawScreenshot).toHaveBeenCalledWith("event-1", Buffer.from("fake-image-bytes"));
  });

  it("lanza NotFoundException si el evento no existe", async () => {
    const { eventRepository, imageStorage } = makeDeps();
    eventRepository.findById.mockResolvedValue(null);
    const useCase = new UploadEventDrawScreenshotUseCase(eventRepository, imageStorage);

    await expect(useCase.execute("no-existe", Buffer.from("x"))).rejects.toThrow(NotFoundException);
  });

  it("lanza PayloadTooLargeException si el buffer supera 2MB, sin llegar a llamar a LocalImageStorageService", async () => {
    const { eventRepository, imageStorage } = makeDeps();
    const useCase = new UploadEventDrawScreenshotUseCase(eventRepository, imageStorage);
    const oversized = Buffer.alloc(2 * 1024 * 1024 + 1);

    await expect(useCase.execute("event-1", oversized)).rejects.toThrow(PayloadTooLargeException);
    expect(imageStorage.saveEventDrawScreenshot).not.toHaveBeenCalled();
  });
});
