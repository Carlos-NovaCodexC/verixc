import { describe, expect, it } from "vitest";
import { ApiError } from "./http-client";
import { classifyStepUpError } from "./step-up-error";

describe("classifyStepUpError", () => {
  it("clasifica un 401 (código TOTP incorrecto) como 'invalid'", () => {
    expect(classifyStepUpError(new ApiError(401, "código TOTP inválido"))).toBe("invalid");
  });

  it("clasifica un 429 (rate limit) como 'rate-limited'", () => {
    expect(classifyStepUpError(new ApiError(429, "ThrottlerException: Too Many Requests"))).toBe("rate-limited");
  });

  it("clasifica un 500 como 'generic'", () => {
    expect(classifyStepUpError(new ApiError(500, "internal error"))).toBe("generic");
  });

  it("clasifica un error que no es ApiError (ej. fallo de red) como 'generic'", () => {
    expect(classifyStepUpError(new TypeError("Failed to fetch"))).toBe("generic");
  });
});
