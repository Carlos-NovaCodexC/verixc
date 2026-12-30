import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule, GlobalThrottlerGuard } from "../../../app.module";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("Visor del log de auditoría y exportación CSV (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let superAdmin: string;
  let operator: string;
  let campaignId: string;
  let eventId: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GlobalThrottlerGuard).useValue({ canActivate: () => true }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = moduleRef.get(PrismaService);
    const tokens = moduleRef.get(AccessTokenService);
    const admin = await prisma.user.create({ data: { email: `audit-e2e-${Date.now()}@verixc.local`, passwordHash: "x", role: "SUPER_ADMIN" } });
    superAdmin = tokens.sign({ sub: admin.id, role: Role.SUPER_ADMIN });
    operator = tokens.sign({ sub: "op-1", role: Role.OPERATOR });
    const campaign = await prisma.campaign.create({ data: { name: "C audit", description: "d", currency: "USDT_BEP20", rules: "r" } });
    campaignId = campaign.id;
    const event = await prisma.event.create({
      data: { campaignId, name: "E", prizeDescription: "p", eventDate: new Date(Date.now() + 30 * 86400_000), selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 2 },
    });
    eventId = event.id;
    await prisma.order.create({
      data: { eventId, publicName: "=EVIL()", whatsapp: "+57 300", quantity: 1, unitPrice: 2, totalValue: 2, currency: "USDT_BEP20", expiresAt: new Date(), numbers: { create: [{ eventId, number: 4 }] } },
    });
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { eventId } });
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await app.close();
  });

  it("GET /audit-log: sin sesión 401; operador 403; super admin 200 con lista", async () => {
    await request(app.getHttpServer()).get("/audit-log").expect(401);
    await request(app.getHttpServer()).get("/audit-log").set("Authorization", `Bearer ${operator}`).expect(403);
    const res = await request(app.getHttpServer()).get("/audit-log?limit=5").set("Authorization", `Bearer ${superAdmin}`).expect(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeLessThanOrEqual(5);
  });

  it("GET /events/:id/orders/export.csv: público 401; operador y admin descargan; fórmulas neutralizadas; queda auditoría", async () => {
    await request(app.getHttpServer()).get(`/events/${eventId}/orders/export.csv`).expect(401);
    const res = await request(app.getHttpServer()).get(`/events/${eventId}/orders/export.csv`).set("Authorization", `Bearer ${operator}`).expect(200);
    expect(res.headers["content-type"]).toMatch(/text\/csv/);
    expect(res.headers["content-disposition"]).toMatch(/attachment/);
    expect(res.text).toContain("'=EVIL()");
    const log = await request(app.getHttpServer()).get("/audit-log?action=ORDERS_EXPORTED").set("Authorization", `Bearer ${superAdmin}`).expect(200);
    expect(log.body.some((e: { entityId: string }) => e.entityId === eventId)).toBe(true);
  });
});
