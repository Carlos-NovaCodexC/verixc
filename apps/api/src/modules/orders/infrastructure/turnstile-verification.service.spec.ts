import { TurnstileVerificationService } from "./turnstile-verification.service";

describe("TurnstileVerificationService", () => {
  const originalSecret = process.env.TURNSTILE_SECRET_KEY;
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env.TURNSTILE_SECRET_KEY = "test-secret";
  });

  afterEach(() => {
    process.env.TURNSTILE_SECRET_KEY = originalSecret;
    global.fetch = originalFetch;
  });

  it("devuelve true cuando Cloudflare responde success:true", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    }) as unknown as typeof fetch;

    const service = new TurnstileVerificationService();
    expect(await service.verify("token-valido", "1.2.3.4")).toBe(true);
  });

  it("devuelve false cuando Cloudflare responde success:false", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: false }),
    }) as unknown as typeof fetch;

    const service = new TurnstileVerificationService();
    expect(await service.verify("token-invalido", null)).toBe(false);
  });

  it("devuelve false si la respuesta HTTP no es ok", async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false }) as unknown as typeof fetch;
    const service = new TurnstileVerificationService();
    expect(await service.verify("token", null)).toBe(false);
  });

  it("devuelve false si TURNSTILE_SECRET_KEY no está configurada (sin llamar a fetch)", async () => {
    delete process.env.TURNSTILE_SECRET_KEY;
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy as unknown as typeof fetch;

    const service = new TurnstileVerificationService();
    expect(await service.verify("token", null)).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
