import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn().mockResolvedValue([]) };
});
import { RulesScreen } from "./RulesScreen";

describe("RulesScreen", () => {
  it("explica participación, reserva de 15 minutos, pagos, bloqueos, ganador y entrega", () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><RulesScreen /></MemoryRouter></QueryClientProvider>);
    expect(screen.getByRole("heading", { level: 1, name: "Reglas del sorteo" })).toBeInTheDocument();
    for (const h of ["Cómo participar", "Reserva de 15 minutos", "Pagos: monto exacto, de menos y de más", "Qué queda bloqueado", "Cómo se elige al ganador", "Cómo se entrega el premio"]) {
      expect(screen.getByRole("heading", { name: h })).toBeInTheDocument();
    }
    expect(screen.getByText(/monto exacto/i, { selector: "p" })).toBeInTheDocument();
  });
});
