import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { AuthContext } from "../auth/hooks/AuthContext";
import { CampaignFormScreen } from "./CampaignFormScreen";

function renderScreen(initialPath = "/campaigns/new") {
  const queryClient = new QueryClient();
  const value = {
    status: "AUTHENTICATED" as const,
    pendingAuthToken: null,
    role: "SUPER_ADMIN" as const,
    setPendingAuth: vi.fn(),
    setAuthenticated: vi.fn(),
    clearSession: vi.fn(),
  };
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <AuthContext.Provider value={value}>
          <Routes>
            <Route path="/campaigns/new" element={<CampaignFormScreen />} />
            <Route path="/campaigns/:id/edit" element={<CampaignFormScreen />} />
            <Route path="/campaigns/:id" element={<div>detalle de campaña</div>} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CampaignFormScreen", () => {
  // apiFetch está mockeado a nivel de módulo (persiste entre tests de este
  // archivo); sin limpiar su historial, "en modo edición" del test de
  // reintento heredaría llamadas de tests anteriores y rompería
  // toHaveBeenCalledTimes.
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("crea la campaña sin imagen y navega al detalle", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ id: "c1", name: "Festival Cripto" });
    renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/nombre/i), "Festival Cripto");
    await user.type(screen.getByLabelText(/descripción/i), "desc");
    await user.type(screen.getByLabelText(/reglas/i), "reglas");
    await user.click(screen.getByRole("button", { name: /guardar/i }));

    await waitFor(() => expect(screen.getByText("detalle de campaña")).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledWith(
      "/campaigns",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ name: "Festival Cripto", description: "desc", currency: "USDT_BEP20", rules: "reglas" }),
      }),
    );
  });

  it("si la campaña se crea pero la subida de imagen falla, muestra el aviso y permite reintentar solo la imagen", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ id: "c1", name: "Festival Cripto" })
      .mockRejectedValueOnce(new Error("fallo de red"))
      .mockResolvedValueOnce({ imageUrl: "/uploads/campaigns/c1/x.webp" });
    renderScreen();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/nombre/i), "Festival Cripto");
    await user.type(screen.getByLabelText(/descripción/i), "desc");
    await user.type(screen.getByLabelText(/reglas/i), "reglas");
    const file = new File(["fake"], "imagen.png", { type: "image/png" });
    await user.upload(screen.getByLabelText(/imagen/i), file);
    await user.click(screen.getByRole("button", { name: /guardar/i }));

    await waitFor(() =>
      expect(screen.getByText("La campaña se guardó correctamente, pero no se pudo subir la imagen.")).toBeInTheDocument(),
    );
    expect(screen.queryByText("detalle de campaña")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /reintentar subida/i }));
    await waitFor(() => expect(screen.getByText("detalle de campaña")).toBeInTheDocument());
    // 3 llamadas en total: crear campaña + subida fallida + reintento de
    // subida. La aserción original (`not.toHaveBeenCalledWith("/campaigns")`)
    // era autocontradictoria: la creación en sí ya es una llamada legítima a
    // "/campaigns", así que nunca podía pasar. Lo que realmente hay que
    // verificar es que la 3ª llamada (el reintento) golpea el endpoint de
    // imagen, no que recrea la campaña.
    expect(apiFetch).toHaveBeenCalledTimes(3);
    expect(apiFetch).toHaveBeenNthCalledWith(
      3,
      "/campaigns/c1/image",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("en modo edición, precarga los campos de la campaña existente y guarda con PATCH", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        id: "c1", name: "Festival Cripto", description: "desc original", imageUrl: null,
        status: "BORRADOR", currency: "USDT_BEP20", rules: "reglas originales",
      })
      .mockResolvedValueOnce({ id: "c1", name: "Festival Cripto Actualizado" });
    renderScreen("/campaigns/c1/edit");
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByLabelText(/nombre/i)).toHaveValue("Festival Cripto"));
    expect(screen.getByLabelText(/descripción/i)).toHaveValue("desc original");

    await user.clear(screen.getByLabelText(/nombre/i));
    await user.type(screen.getByLabelText(/nombre/i), "Festival Cripto Actualizado");
    await user.click(screen.getByRole("button", { name: /guardar/i }));

    await waitFor(() => expect(screen.getByText("detalle de campaña")).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledWith(
      "/campaigns/c1",
      expect.objectContaining({ method: "PATCH" }),
    );
  });
});
