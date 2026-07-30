import { Injectable, UnprocessableEntityException } from "@nestjs/common";
import { randomUUID } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import { join } from "path";
import sharp from "sharp";

const MAX_WIDTH = 1600;

@Injectable()
export class LocalImageStorageService {
  async saveCampaignImage(campaignId: string, buffer: Buffer): Promise<string> {
    let resized: Buffer;
    try {
      resized = await sharp(buffer).resize({ width: MAX_WIDTH, withoutEnlargement: true }).webp().toBuffer();
    } catch {
      throw new UnprocessableEntityException("el archivo no es una imagen válida");
    }

    const uploadsRoot = join(process.cwd(), process.env.UPLOADS_DIR ?? "uploads", "campaigns");
    const dir = join(uploadsRoot, campaignId);
    await mkdir(dir, { recursive: true });
    const filename = `${randomUUID()}.webp`;
    await writeFile(join(dir, filename), resized);

    return `/uploads/campaigns/${campaignId}/${filename}`;
  }

  async saveEventDrawScreenshot(eventId: string, buffer: Buffer): Promise<string> {
    let resized: Buffer;
    try {
      resized = await sharp(buffer).resize({ width: MAX_WIDTH, withoutEnlargement: true }).webp().toBuffer();
    } catch {
      throw new UnprocessableEntityException("el archivo no es una imagen válida");
    }

    const uploadsRoot = join(process.cwd(), process.env.UPLOADS_DIR ?? "uploads", "events");
    const dir = join(uploadsRoot, eventId, "draw-screenshots");
    await mkdir(dir, { recursive: true });
    const filename = `${randomUUID()}.webp`;
    await writeFile(join(dir, filename), resized);

    return `/uploads/events/${eventId}/draw-screenshots/${filename}`;
  }
}
