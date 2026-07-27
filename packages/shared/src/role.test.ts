import { describe, expect, it } from "vitest";
import { Role, isValidRole } from "./role";

describe("isValidRole", () => {
  it("acepta los roles válidos del sistema", () => {
    expect(isValidRole(Role.SUPER_ADMIN)).toBe(true);
    expect(isValidRole(Role.OPERATOR)).toBe(true);
  });

  it("rechaza valores que no son roles", () => {
    expect(isValidRole("ADMIN")).toBe(false);
    expect(isValidRole("")).toBe(false);
  });
});
