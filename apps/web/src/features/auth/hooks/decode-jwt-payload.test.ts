import { describe, expect, it } from "vitest";
import { decodeJwtPayload } from "./decode-jwt-payload";

describe("decodeJwtPayload", () => {
  it("decodifica sub y role del payload", () => {
    const payload = { sub: "user-1", role: "SUPER_ADMIN" };
    const token = `header.${btoa(JSON.stringify(payload))}.signature`;
    expect(decodeJwtPayload(token)).toEqual(payload);
  });
});
