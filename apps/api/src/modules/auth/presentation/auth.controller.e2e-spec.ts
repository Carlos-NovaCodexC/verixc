import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { authenticator } from "otplib";

describe("POST /auth/login (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("rechaza credenciales inexistentes (401)", async () => {
    const res = await request(app.getHttpServer())
      .post("/auth/login")
      .send({ email: "no-existe@verixc.local", password: "x" });
    expect(res.status).toBe(401);
  });
});

describe("POST /auth/password/change (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("rechaza un pendingAuthToken inválido (401)", async () => {
    const res = await request(app.getHttpServer())
      .post("/auth/password/change")
      .send({ pendingAuthToken: "invalido", newPassword: "nuevaContraseñaSegura" });
    expect(res.status).toBe(401);
  });
});

describe("POST /auth/2fa/enroll (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("rechaza un pendingAuthToken inválido (401)", async () => {
    const res = await request(app.getHttpServer()).post("/auth/2fa/enroll").send({ pendingAuthToken: "invalido" });
    expect(res.status).toBe(401);
  });
});

describe("POST /auth/2fa/enroll/confirm (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let passwordHasher: PasswordHasher;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = moduleRef.get(PrismaService);
    passwordHasher = moduleRef.get(PasswordHasher);
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(async () => {
    // Limpiar usuario de prueba. Escopado por email (no deleteMany() global) — este
    // archivo corre en su propio worker de Jest en paralelo con otros *.e2e-spec.ts contra
    // la misma base de datos compartida; un deleteMany() sin `where` sobre RefreshToken
    // borraba también los tokens creados en ese instante por otros archivos (p. ej.
    // full-auth-flow.e2e-spec.ts), produciendo un fallo intermitente en su aserción de
    // detección de reuso de refresh token.
    await prisma.refreshToken.deleteMany({ where: { user: { email: "test-totp@verixc.local" } } });
    await prisma.backupCode.deleteMany({ where: { user: { email: "test-totp@verixc.local" } } });
    await prisma.user.deleteMany({ where: { email: "test-totp@verixc.local" } });
  });

  it("rechaza un pendingAuthToken inválido (401)", async () => {
    const res = await request(app.getHttpServer())
      .post("/auth/2fa/enroll/confirm")
      .send({ pendingAuthToken: "invalido", code: "000000" });
    expect(res.status).toBe(401);
  });

  it("completa el flujo feliz de enrolamiento 2FA con seguridad en cookie (201)", async () => {
    // 1. Crear usuario de prueba con contraseña conocida y totpEnabled: false
    const testPassword = "TestPassword123!";
    const passwordHash = await passwordHasher.hash(testPassword);
    await prisma.user.create({
      data: {
        email: "test-totp@verixc.local",
        passwordHash,
        role: "SUPER_ADMIN",
        totpEnabled: false,
        mustChangePassword: false,
      },
    });

    // 2. Llamar a POST /auth/login para obtener pendingAuthToken
    const loginRes = await request(app.getHttpServer()).post("/auth/login").send({
      email: "test-totp@verixc.local",
      password: testPassword,
    });
    expect(loginRes.status).toBe(201);
    const { pendingAuthToken } = loginRes.body;
    expect(pendingAuthToken).toBeDefined();

    // 3. Llamar a POST /auth/2fa/enroll para obtener el secret
    const enrollRes = await request(app.getHttpServer())
      .post("/auth/2fa/enroll")
      .send({ pendingAuthToken });
    expect(enrollRes.status).toBe(201);
    const { secret } = enrollRes.body;
    expect(secret).toBeDefined();

    // 4. Generar código TOTP válido usando otplib
    const totpCode = authenticator.generate(secret);
    expect(totpCode).toMatch(/^\d{6}$/);

    // 5. Llamar a POST /auth/2fa/enroll/confirm
    const confirmRes = await request(app.getHttpServer())
      .post("/auth/2fa/enroll/confirm")
      .send({ pendingAuthToken, code: totpCode });

    // Verificar status 201
    expect(confirmRes.status).toBe(201);

    // Verificar body: tiene accessToken y backupCodes, pero NO refreshToken
    expect(confirmRes.body.accessToken).toBeDefined();
    expect(confirmRes.body.backupCodes).toBeDefined();
    expect(Array.isArray(confirmRes.body.backupCodes)).toBe(true);
    expect(confirmRes.body.backupCodes.length).toBe(10);
    expect(confirmRes.body.refreshToken).toBeUndefined();

    // Verificar header Set-Cookie contiene la cookie con atributos correctos
    const setCookieHeader = confirmRes.headers["set-cookie"];
    expect(setCookieHeader).toBeDefined();
    const cookieArray = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
    const refreshTokenCookie = cookieArray.find((cookie: string) =>
      cookie.startsWith("refreshToken="),
    );
    expect(refreshTokenCookie).toBeDefined();
    expect(refreshTokenCookie).toContain("HttpOnly");
    // `Secure` depende de NODE_ENV === "production" (Módulo 4, Tarea 15): sobre
    // HTTP local (dev/tests, NODE_ENV=test) el navegador descarta silenciosamente
    // una cookie Secure, rompiendo la persistencia de sesión tras una recarga
    // completa. En producción (HTTPS vía Nginx) sí debe llevar Secure — ver el
    // test dedicado a ese caso en el describe de /auth/2fa/verify.
    expect(refreshTokenCookie).not.toContain("Secure");
    expect(refreshTokenCookie).toContain("SameSite=Strict");
    expect(refreshTokenCookie).toContain("Path=/");
    // 30 días en segundos — debe coincidir con REFRESH_TOKEN_TTL_MS del lado
    // servidor (issue-session.use-case.ts / refresh-token.use-case.ts).
    expect(refreshTokenCookie).toContain("Max-Age=2592000");
  });
});

describe("POST /auth/2fa/verify (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let passwordHasher: PasswordHasher;
  let secretCipher: SecretCipher;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = moduleRef.get(PrismaService);
    passwordHasher = moduleRef.get(PasswordHasher);
    secretCipher = moduleRef.get(SecretCipher);
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(async () => {
    // Limpiar usuario de prueba. Escopado por email (no deleteMany() global) — ver el
    // comentario equivalente en el describe de "/auth/2fa/enroll/confirm" arriba: un borrado
    // global de RefreshToken/BackupCode interfiere con otros archivos e2e corriendo en
    // paralelo contra la misma base de datos.
    const emails = ["test-verify-2fa@verixc.local", "test-verify-2fa-prod@verixc.local"];
    await prisma.refreshToken.deleteMany({ where: { user: { email: { in: emails } } } });
    await prisma.backupCode.deleteMany({ where: { user: { email: { in: emails } } } });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
  });

  it("rechaza un pendingAuthToken inválido (401)", async () => {
    const res = await request(app.getHttpServer()).post("/auth/2fa/verify").send({ pendingAuthToken: "invalido", code: "000000" });
    expect(res.status).toBe(401);
  });

  it("emite sesión con un código TOTP válido y protege la cookie de refreshToken (201)", async () => {
    // 1. Crear usuario de prueba ya enrolado en 2FA (totpEnabled: true) con secret conocido
    const testPassword = "TestPassword123!";
    const passwordHash = await passwordHasher.hash(testPassword);
    const plainSecret = authenticator.generateSecret();
    const encryptedSecret = secretCipher.encrypt(plainSecret);
    await prisma.user.create({
      data: {
        email: "test-verify-2fa@verixc.local",
        passwordHash,
        role: "SUPER_ADMIN",
        totpEnabled: true,
        totpSecret: encryptedSecret,
        mustChangePassword: false,
      },
    });

    // 2. Login para obtener pendingAuthToken
    const loginRes = await request(app.getHttpServer()).post("/auth/login").send({
      email: "test-verify-2fa@verixc.local",
      password: testPassword,
    });
    expect(loginRes.status).toBe(201);
    const { pendingAuthToken } = loginRes.body;
    expect(pendingAuthToken).toBeDefined();

    // 3. Generar código TOTP válido y verificar
    const totpCode = authenticator.generate(plainSecret);
    const verifyRes = await request(app.getHttpServer())
      .post("/auth/2fa/verify")
      .send({ pendingAuthToken, code: totpCode });

    expect(verifyRes.status).toBe(201);

    // El body debe traer accessToken pero NUNCA el refreshToken
    expect(verifyRes.body.accessToken).toBeDefined();
    expect(verifyRes.body.refreshToken).toBeUndefined();

    // La cookie debe llevar los atributos de seguridad esperados
    const setCookieHeader = verifyRes.headers["set-cookie"];
    expect(setCookieHeader).toBeDefined();
    const cookieArray = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
    const refreshTokenCookie = cookieArray.find((cookie: string) => cookie.startsWith("refreshToken="));
    expect(refreshTokenCookie).toBeDefined();
    expect(refreshTokenCookie).toContain("HttpOnly");
    // Ver la nota equivalente en el test de /2fa/enroll/confirm: Secure depende
    // de NODE_ENV === "production", ausente aquí porque los tests corren con
    // NODE_ENV=test (default de Jest).
    expect(refreshTokenCookie).not.toContain("Secure");
    expect(refreshTokenCookie).toContain("SameSite=Strict");
    expect(refreshTokenCookie).toContain("Path=/");
    expect(refreshTokenCookie).toContain("Max-Age=2592000");
  });

  it("emite la cookie de refreshToken con Secure cuando NODE_ENV=production", async () => {
    const testPassword = "TestPassword123!";
    const passwordHash = await passwordHasher.hash(testPassword);
    const plainSecret = authenticator.generateSecret();
    const encryptedSecret = secretCipher.encrypt(plainSecret);
    await prisma.user.create({
      data: {
        email: "test-verify-2fa-prod@verixc.local",
        passwordHash,
        role: "SUPER_ADMIN",
        totpEnabled: true,
        totpSecret: encryptedSecret,
        mustChangePassword: false,
      },
    });

    const loginRes = await request(app.getHttpServer()).post("/auth/login").send({
      email: "test-verify-2fa-prod@verixc.local",
      password: testPassword,
    });
    const { pendingAuthToken } = loginRes.body;
    const totpCode = authenticator.generate(plainSecret);

    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    let verifyRes;
    try {
      verifyRes = await request(app.getHttpServer())
        .post("/auth/2fa/verify")
        .send({ pendingAuthToken, code: totpCode });
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
    }

    expect(verifyRes.status).toBe(201);
    const setCookieHeader = verifyRes.headers["set-cookie"];
    const cookieArray = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
    const refreshTokenCookie = cookieArray.find((cookie: string) => cookie.startsWith("refreshToken="));
    expect(refreshTokenCookie).toContain("Secure");
  });
});

describe("POST /auth/refresh (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("rechaza sin cookie refreshToken (401)", async () => {
    const res = await request(app.getHttpServer()).post("/auth/refresh");
    expect(res.status).toBe(401);
  });
});

describe("POST /auth/logout (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let passwordHasher: PasswordHasher;
  let secretCipher: SecretCipher;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = moduleRef.get(PrismaService);
    passwordHasher = moduleRef.get(PasswordHasher);
    secretCipher = moduleRef.get(SecretCipher);
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(async () => {
    await prisma.refreshToken.deleteMany({ where: { user: { email: "test-logout@verixc.local" } } });
    await prisma.user.deleteMany({ where: { email: "test-logout@verixc.local" } });
  });

  it("responde éxito incluso sin cookie (idempotente)", async () => {
    const res = await request(app.getHttpServer()).post("/auth/logout");
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ success: true });
  });

  it("limpia la cookie refreshToken con el mismo Path con el que se emitió", async () => {
    const testPassword = "TestPassword123!";
    const passwordHash = await passwordHasher.hash(testPassword);
    const plainSecret = authenticator.generateSecret();
    const encryptedSecret = secretCipher.encrypt(plainSecret);
    await prisma.user.create({
      data: {
        email: "test-logout@verixc.local",
        passwordHash,
        role: "SUPER_ADMIN",
        totpEnabled: true,
        totpSecret: encryptedSecret,
        mustChangePassword: false,
      },
    });
    const loginRes = await request(app.getHttpServer()).post("/auth/login").send({
      email: "test-logout@verixc.local",
      password: testPassword,
    });
    const { pendingAuthToken } = loginRes.body;
    const totpCode = authenticator.generate(plainSecret);
    const verifyRes = await request(app.getHttpServer())
      .post("/auth/2fa/verify")
      .send({ pendingAuthToken, code: totpCode });
    const cookieArray = (Array.isArray(verifyRes.headers["set-cookie"])
      ? verifyRes.headers["set-cookie"]
      : [verifyRes.headers["set-cookie"]]) as string[];
    const issuedCookie = cookieArray.find((cookie) => cookie.startsWith("refreshToken="))!;
    const cookiePair = issuedCookie.split(";")[0];

    const logoutRes = await request(app.getHttpServer()).post("/auth/logout").set("Cookie", cookiePair);

    expect(logoutRes.status).toBe(201);
    const clearedCookieArray = (Array.isArray(logoutRes.headers["set-cookie"])
      ? logoutRes.headers["set-cookie"]
      : [logoutRes.headers["set-cookie"]]) as string[];
    const clearedCookie = clearedCookieArray.find((cookie) => cookie.startsWith("refreshToken="));
    expect(clearedCookie).toBeDefined();
    expect(clearedCookie).toContain("Path=/");
    // clearCookie fuerza una fecha de expiración en el pasado — sin `Path`
    // coincidente con el de la cookie original, el navegador la trata como
    // una cookie distinta y nunca borra la real.
    expect(clearedCookie).toMatch(/Expires=/);
  });
});

describe("POST /auth/sessions/revoke-all (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("rechaza sin token de acceso (401)", async () => {
    const res = await request(app.getHttpServer()).post("/auth/sessions/revoke-all");
    expect(res.status).toBe(401);
  });
});

describe("POST /auth/step-up/verify (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("rechaza sin token de acceso (401)", async () => {
    const res = await request(app.getHttpServer()).post("/auth/step-up/verify").send({ code: "123456" });
    expect(res.status).toBe(401);
  });
});
