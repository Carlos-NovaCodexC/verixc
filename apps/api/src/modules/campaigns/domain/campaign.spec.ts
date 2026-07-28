import { canTransitionCampaignStatus } from "./campaign";

describe("canTransitionCampaignStatus", () => {
  it("permite BORRADOR -> ACTIVA", () => {
    expect(canTransitionCampaignStatus("BORRADOR", "ACTIVA")).toBe(true);
  });

  it("permite ACTIVA -> FINALIZADA", () => {
    expect(canTransitionCampaignStatus("ACTIVA", "FINALIZADA")).toBe(true);
  });

  it("permite BORRADOR -> CANCELADA y ACTIVA -> CANCELADA", () => {
    expect(canTransitionCampaignStatus("BORRADOR", "CANCELADA")).toBe(true);
    expect(canTransitionCampaignStatus("ACTIVA", "CANCELADA")).toBe(true);
  });

  it("rechaza BORRADOR -> FINALIZADA (debe pasar por ACTIVA)", () => {
    expect(canTransitionCampaignStatus("BORRADOR", "FINALIZADA")).toBe(false);
  });

  it("rechaza cualquier transición desde FINALIZADA o CANCELADA (terminales)", () => {
    expect(canTransitionCampaignStatus("FINALIZADA", "ACTIVA")).toBe(false);
    expect(canTransitionCampaignStatus("CANCELADA", "BORRADOR")).toBe(false);
  });
});
