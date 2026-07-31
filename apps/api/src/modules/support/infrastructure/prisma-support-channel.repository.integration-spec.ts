import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaSupportChannelRepository } from "./prisma-support-channel.repository";

describe("PrismaSupportChannelRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaSupportChannelRepository;
  const createdIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaSupportChannelRepository(prisma);
  });

  afterAll(async () => {
    await prisma.supportChannel.deleteMany({ where: { id: { in: createdIds } } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("create/findById/list funcionan sobre Postgres real", async () => {
    const created = await repository.create({ type: "WHATSAPP", handle: "50688887777" });
    createdIds.push(created.id);

    const found = await repository.findById(created.id);
    const all = await repository.list();

    expect(found).toEqual(created);
    expect(all.map((c) => c.id)).toContain(created.id);
  });

  it("activate desactiva atómicamente cualquier otro canal activo", async () => {
    const first = await repository.create({ type: "WHATSAPP", handle: "50688887777" });
    createdIds.push(first.id);
    const second = await repository.create({ type: "TELEGRAM", handle: "verixc_soporte" });
    createdIds.push(second.id);

    await repository.activate(first.id);
    const secondActivated = await repository.activate(second.id);

    const firstReloaded = await repository.findById(first.id);
    expect(firstReloaded!.isActive).toBe(false);
    expect(secondActivated.isActive).toBe(true);
    const activeCount = await prisma.supportChannel.count({ where: { isActive: true, id: { in: [first.id, second.id] } } });
    expect(activeCount).toBe(1);
  });

  it("findActive devuelve null si ninguno está activo", async () => {
    const channel = await repository.create({ type: "WHATSAPP", handle: "50699998888" });
    createdIds.push(channel.id);
    await repository.deactivate((await repository.activate(channel.id)).id);

    const active = await repository.findActive();

    expect(active).toBeNull();
  });
});
