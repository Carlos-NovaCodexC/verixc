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

  it("activate no afecta a otros canales — pueden quedar varios activos simultáneamente", async () => {
    const first = await repository.create({ type: "WHATSAPP", handle: "50688887777" });
    createdIds.push(first.id);
    const second = await repository.create({ type: "TELEGRAM", handle: "verixc_soporte" });
    createdIds.push(second.id);

    await repository.activate(first.id);
    const secondActivated = await repository.activate(second.id);

    const firstReloaded = await repository.findById(first.id);
    expect(firstReloaded!.isActive).toBe(true);
    expect(secondActivated.isActive).toBe(true);
    const activeCount = await prisma.supportChannel.count({ where: { isActive: true, id: { in: [first.id, second.id] } } });
    expect(activeCount).toBe(2);
  });

  it("listActive devuelve un arreglo vacío si ninguno está activo, y todos los activos cuando hay varios", async () => {
    const first = await repository.create({ type: "WHATSAPP", handle: "50699998888" });
    createdIds.push(first.id);
    const second = await repository.create({ type: "TELEGRAM", handle: "verixc_soporte2" });
    createdIds.push(second.id);
    await repository.deactivate((await repository.activate(first.id)).id);

    expect((await repository.listActive()).map((c) => c.id)).not.toContain(first.id);

    await repository.activate(first.id);
    await repository.activate(second.id);
    const active = await repository.listActive();

    expect(active.map((c) => c.id)).toEqual(expect.arrayContaining([first.id, second.id]));
  });
});
