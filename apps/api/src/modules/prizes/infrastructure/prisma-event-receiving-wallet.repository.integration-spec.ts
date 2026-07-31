import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaEventReceivingWalletRepository } from "./prisma-event-receiving-wallet.repository";

describe("PrismaEventReceivingWalletRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaEventReceivingWalletRepository;
  let campaignId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaEventReceivingWalletRepository(prisma);
    const campaign = await prisma.campaign.create({
      data: { name: "Campaña wallets integración", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
  });

  afterAll(async () => {
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  async function createEvent() {
    return prisma.event.create({
      data: {
        campaignId, name: `Evento wallet ${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
        prizeDescription: "100 USDT", eventDate: new Date(Date.now() + 24 * 60 * 60_000),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "BORRADOR",
      },
    });
  }

  it("addAndActivate crea la primera wallet activa y sincroniza Event.receivingWalletAddress", async () => {
    const event = await createEvent();

    const wallet = await repository.addAndActivate({
      eventId: event.id, address: "0x1111111111111111111111111111111111111111", label: "Principal", createdByUserId: "admin-1",
    });

    expect(wallet.isActive).toBe(true);
    const updatedEvent = await prisma.event.findUnique({ where: { id: event.id } });
    expect(updatedEvent!.receivingWalletAddress).toBe("0x1111111111111111111111111111111111111111");
  });

  it("addAndActivate desactiva la wallet anterior atómicamente al agregar una nueva", async () => {
    const event = await createEvent();
    const first = await repository.addAndActivate({
      eventId: event.id, address: "0x2222222222222222222222222222222222222222", label: null, createdByUserId: "admin-1",
    });

    const second = await repository.addAndActivate({
      eventId: event.id, address: "0x3333333333333333333333333333333333333333", label: null, createdByUserId: "admin-1",
    });

    const firstReloaded = await repository.findById(first.id);
    expect(firstReloaded!.isActive).toBe(false);
    expect(firstReloaded!.deactivatedAt).not.toBeNull();
    expect(second.isActive).toBe(true);
    const activeCount = await prisma.eventReceivingWallet.count({ where: { eventId: event.id, isActive: true } });
    expect(activeCount).toBe(1);
  });

  it("activateExisting reactiva una wallet del historial y desactiva la vigente", async () => {
    const event = await createEvent();
    const first = await repository.addAndActivate({
      eventId: event.id, address: "0x4444444444444444444444444444444444444444", label: null, createdByUserId: "admin-1",
    });
    await repository.addAndActivate({
      eventId: event.id, address: "0x5555555555555555555555555555555555555555", label: null, createdByUserId: "admin-1",
    });

    const reactivated = await repository.activateExisting(first.id, event.id);

    expect(reactivated!.isActive).toBe(true);
    expect(reactivated!.address).toBe("0x4444444444444444444444444444444444444444");
    const updatedEvent = await prisma.event.findUnique({ where: { id: event.id } });
    expect(updatedEvent!.receivingWalletAddress).toBe("0x4444444444444444444444444444444444444444");
    const activeCount = await prisma.eventReceivingWallet.count({ where: { eventId: event.id, isActive: true } });
    expect(activeCount).toBe(1);
  });

  it("activateExisting devuelve null si la wallet no pertenece al evento", async () => {
    const eventA = await createEvent();
    const eventB = await createEvent();
    const walletOfA = await repository.addAndActivate({
      eventId: eventA.id, address: "0x6666666666666666666666666666666666666666", label: null, createdByUserId: "admin-1",
    });

    const result = await repository.activateExisting(walletOfA.id, eventB.id);

    expect(result).toBeNull();
  });

  it("PRUEBA ADVERSARIAL REAL: N addAndActivate concurrentes para el mismo evento nunca dejan más de una wallet activa", async () => {
    const event = await createEvent();

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        repository.addAndActivate({
          eventId: event.id, address: `0x${String(i).padStart(40, "7")}`, label: null, createdByUserId: "admin-1",
        }),
      ),
    );

    expect(results).toHaveLength(10);
    const activeCount = await prisma.eventReceivingWallet.count({ where: { eventId: event.id, isActive: true } });
    expect(activeCount).toBe(1);
    const totalCount = await prisma.eventReceivingWallet.count({ where: { eventId: event.id } });
    expect(totalCount).toBe(10);
  });

  it("PRUEBA ADVERSARIAL DIRECTA DEL ÍNDICE: un INSERT crudo que intenta una segunda fila activa es rechazado por Postgres, no solo por la aplicación", async () => {
    const event = await createEvent();
    await repository.addAndActivate({
      eventId: event.id, address: "0x8888888888888888888888888888888888888888", label: null, createdByUserId: "admin-1",
    });

    // Prisma envuelve el error crudo de Postgres — el código 23505 es
    // unique_violation (confirmado real: el mensaje real incluye "already
    // exists" sobre la columna "eventId", no la frase literal "unique
    // constraint").
    await expect(
      prisma.$executeRaw`INSERT INTO "EventReceivingWallet" (id, "eventId", address, "isActive", "createdAt")
        VALUES (gen_random_uuid()::text, ${event.id}, '0x9999999999999999999999999999999999999999', true, now())`,
    ).rejects.toThrow(/23505|already exists/i);
  });

  it("updateLabel actualiza solo el label, sin tocar address ni isActive", async () => {
    const event = await createEvent();
    const wallet = await repository.addAndActivate({
      eventId: event.id, address: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", label: "Original", createdByUserId: "admin-1",
    });

    const updated = await repository.updateLabel(wallet.id, "Corregido");

    expect(updated.label).toBe("Corregido");
    expect(updated.address).toBe("0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    expect(updated.isActive).toBe(true);
  });
});
