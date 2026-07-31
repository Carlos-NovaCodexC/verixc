import { buildSupportLink } from "./support-link";

describe("buildSupportLink", () => {
  it("construye un link wa.me para WHATSAPP", () => {
    expect(buildSupportLink("WHATSAPP", "50688887777")).toBe("https://wa.me/50688887777");
  });

  it("construye un link t.me para TELEGRAM", () => {
    expect(buildSupportLink("TELEGRAM", "verixc_soporte")).toBe("https://t.me/verixc_soporte");
  });
});
