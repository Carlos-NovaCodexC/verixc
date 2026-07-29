import { describe, expect, it } from "vitest";
import { copy } from "./copy";

describe("copy", () => {
  it("expone los textos del flujo de login", () => {
    expect(copy.login.title).toBe("VERIXC");
    expect(copy.login.submit).toBe("Ingresar");
  });

  it("expone los textos de error compartidos", () => {
    expect(copy.common.loading).toBe("Cargando…");
  });

  it("expone los textos propios del enrolamiento TOTP, distintos del loading genérico", () => {
    expect(copy.enrollTotp.generatingCode).toBe("Generando código…");
    expect(copy.enrollTotp.enrollError).toBe(
      "No se pudo generar el código de verificación. Vuelve a intentarlo desde el inicio de sesión.",
    );
  });

  it("expone los textos de campañas y eventos", () => {
    expect(copy.campaigns.listTitle).toBe("Campañas");
    expect(copy.campaigns.savedImageFailed).toBe(
      "La campaña se guardó correctamente, pero no se pudo subir la imagen.",
    );
    expect(copy.campaigns.eventCountLabel(1)).toBe("1 evento");
    expect(copy.campaigns.eventCountLabel(3)).toBe("3 eventos");
    expect(copy.events.listTitle).toBe("Eventos");
  });

  it("expone el link de navegación a Campañas en shell", () => {
    expect(copy.shell.campaignsLink).toBe("Campañas");
  });

  it("expone los textos de órdenes y catálogo público", () => {
    expect(copy.orders.listTitle).toBe("Órdenes");
    expect(copy.orders.statusNames.RESERVADA).toBe("Reservada");
    expect(copy.orders.expiresInLabel(4, 5)).toBe("Vence en 4:05");
    expect(copy.public.catalogTitle).toBe("Campañas activas");
  });
});
