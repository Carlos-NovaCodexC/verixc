import { hashOpaqueToken } from "./hash-opaque-token";

describe("hashOpaqueToken", () => {
  it("es determinístico para el mismo input", () => {
    expect(hashOpaqueToken("abc")).toBe(hashOpaqueToken("abc"));
  });

  it("produce hashes distintos para inputs distintos", () => {
    expect(hashOpaqueToken("abc")).not.toBe(hashOpaqueToken("abd"));
  });
});
