import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch, ApiError, setAccessToken } from "./http-client";

describe("apiFetch", () => {
  beforeEach(() => {
    setAccessToken(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("incluye credentials y el header Authorization cuando hay accessToken", async () => {
    setAccessToken("token-123");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ hello: "world" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await apiFetch<{ hello: string }>("/ping");

    expect(result).toEqual({ hello: "world" });
    const [, options] = fetchMock.mock.calls[0];
    expect(options.credentials).toBe("include");
    expect(options.headers.get("Authorization")).toBe("Bearer token-123");
  });

  it("lanza ApiError con el status cuando la respuesta no es ok", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      json: async () => ({ message: "credenciales inválidas" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiFetch("/auth/login")).rejects.toThrow(ApiError);
  });

  it("no fuerza Content-Type: application/json cuando el body es FormData", async () => {
    setAccessToken("token-123");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ imageUrl: "/uploads/campaigns/1/x.webp" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const formData = new FormData();
    formData.append("file", new Blob(["fake"]), "fake.png");
    await apiFetch("/campaigns/1/image", { method: "POST", body: formData });

    const [, options] = fetchMock.mock.calls[0];
    expect(options.headers.has("Content-Type")).toBe(false);
    expect(options.headers.get("Authorization")).toBe("Bearer token-123");
    expect(options.body).toBe(formData);
  });

  // Hallazgo real del checkpoint manual (Módulo 4, PaymentsReviewScreen):
  // un PATCH que responde 200 con cuerpo vacío (ej. .../payment-review, cuyo
  // use-case devuelve Promise<void> sin @HttpCode(204) explícito) hacía que
  // res.json() lanzara un SyntaxError real de parseo, rechazando la promesa
  // de apiFetch — lo que en PaymentsReviewScreen hacía fallar silenciosamente
  // el onSuccess de la mutación (nunca se invalidaba la query), dejando la
  // orden ya decidida visible con los mismos botones de acción.
  it("resuelve undefined cuando la respuesta es ok pero el cuerpo está vacío, sin importar el status code exacto", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("Unexpected end of JSON input");
      },
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiFetch("/orders/order-1/payment-review", { method: "PATCH" })).resolves.toBeUndefined();
  });

  it("expone el cuerpo completo de la respuesta en ApiError.body", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      statusText: "Conflict",
      json: async () => ({ message: "números no disponibles", numbers: [5, 12] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      await apiFetch("/events/e1/orders");
      throw new Error("no debió resolver");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).body).toEqual({ message: "números no disponibles", numbers: [5, 12] });
    }
  });
});
