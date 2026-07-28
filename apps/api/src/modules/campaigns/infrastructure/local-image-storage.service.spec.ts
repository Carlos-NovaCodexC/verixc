import { readFileSync } from "fs";
import { rm } from "fs/promises";
import { join } from "path";
import { LocalImageStorageService } from "./local-image-storage.service";

const FIXTURES_DIR = join(__dirname, "__fixtures__");

describe("LocalImageStorageService", () => {
  const service = new LocalImageStorageService();

  afterAll(async () => {
    await rm(join(process.cwd(), "uploads", "campaigns", "test-campaign-1"), { recursive: true, force: true });
  });

  it("guarda una imagen real redimensionada a .webp y devuelve la URL relativa", async () => {
    const buffer = readFileSync(join(FIXTURES_DIR, "sample.png"));
    const url = await service.saveCampaignImage("test-campaign-1", buffer);

    expect(url).toMatch(/^\/uploads\/campaigns\/test-campaign-1\/[a-f0-9-]+\.webp$/);
  });

  it("rechaza un buffer que no es una imagen real, aunque el nombre sugiera que sí lo es", async () => {
    const notAnImage = Buffer.from("esto no es una imagen, es texto plano");

    await expect(service.saveCampaignImage("test-campaign-1", notAnImage)).rejects.toThrow(
      "el archivo no es una imagen válida",
    );
  });
});
