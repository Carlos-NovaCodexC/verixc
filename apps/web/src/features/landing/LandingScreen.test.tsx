import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn().mockResolvedValue(null) };
});

import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { LandingScreen } from "./LandingScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <LandingScreen />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("LandingScreen", () => {
  it("muestra el hero con el slogan oficial y el CTA hacia /participar", () => {
    renderScreen();
    expect(screen.getByText(copy.landing.heroSubtitle)).toBeInTheDocument();
    expect(screen.getByText(copy.landing.heroTagline)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: copy.landing.heroCta })).toHaveAttribute("href", "/participar");
  });

  it("muestra los 5 pasos de Cómo funciona", () => {
    renderScreen();
    copy.landing.howItWorksSteps.forEach((step) => {
      expect(screen.getByText(step)).toBeInTheDocument();
    });
  });

  it("muestra los 5 puntos de Transparencia", () => {
    renderScreen();
    copy.landing.transparencyItems.forEach((item) => {
      expect(screen.getByText(item)).toBeInTheDocument();
    });
  });

  it("muestra las campañas activas reales vía GET /public/campaigns", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) => {
      if (path === "/public/campaigns") return Promise.resolve([{ id: "c1", name: "Festival Cripto", currency: "USDT_BEP20", eventCount: 2 }]);
      if (path === "/public/winners/recent") return Promise.resolve([]);
      return Promise.resolve(null);
    });
    renderScreen();
    expect(await screen.findByText("Festival Cripto")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Festival Cripto/ })).toHaveAttribute("href", "/participar/c1");
  });

  it("muestra los últimos ganadores reales vía GET /public/winners/recent", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) => {
      if (path === "/public/campaigns") return Promise.resolve([]);
      if (path === "/public/winners/recent") {
        return Promise.resolve([
          { eventDrawWinnerId: "w1", campaignId: "c1", campaignName: "Festival Cripto", eventId: "e1", eventName: "Evento 1", prizeDescription: "100 USDT", publicName: "Ana Pérez", numbers: [7], createdAt: "2026-11-01T00:00:00.000Z", delivery: null },
        ]);
      }
      return Promise.resolve(null);
    });
    renderScreen();
    expect(await screen.findByText("Ana Pérez")).toBeInTheDocument();
    expect(screen.getByText("100 USDT")).toBeInTheDocument();
  });

  it("muestra el CTA de auditoría pública hacia /participar", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    renderScreen();
    expect(await screen.findByRole("link", { name: copy.landing.auditCta })).toHaveAttribute("href", "/participar");
  });

  it("el acordeón de FAQ expande cada pregunta al hacer click", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    const user = userEvent.setup();
    renderScreen();
    const firstQuestion = copy.landing.faqItems[0];
    await user.click(await screen.findByText(firstQuestion.question));
    expect(screen.getByText(firstQuestion.answer)).toBeVisible();
  });

  it("ofrece «Cómo se verifica» (reglas) y «Consultar mis números» para quien perdió su enlace", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    renderScreen();
    expect(screen.getByRole("link", { name: copy.landing.howVerifyCta })).toHaveAttribute("href", "/reglas");
    expect(screen.getByRole("link", { name: copy.landing.lostLinkCta })).toHaveAttribute("href", "/consultar");
  });
});
