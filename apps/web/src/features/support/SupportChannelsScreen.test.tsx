import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AuthContext } from "../auth/hooks/AuthContext";
import { SupportChannelsScreen } from "./SupportChannelsScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
  const value = {
    status: "AUTHENTICATED" as const,
    pendingAuthToken: null,
    role: "SUPER_ADMIN" as const,
    setPendingAuth: vi.fn(),
    setAuthenticated: vi.fn(),
    clearSession: vi.fn(),
  };
  render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={value}>
          <SupportChannelsScreen />
        </AuthContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { invalidateSpy };
}

describe("SupportChannelsScreen", () => {
  it("lista los canales existentes con su badge de activo", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { id: "c1", type: "WHATSAPP", handle: "50688887777", isActive: true },
      { id: "c2", type: "TELEGRAM", handle: "verixc_soporte", isActive: false },
    ]);
    renderScreen();

    await waitFor(() => expect(screen.getByText("50688887777")).toBeInTheDocument());
    expect(screen.getByText("verixc_soporte")).toBeInTheDocument();
    expect(screen.getByText(copy.support.activeBadge)).toBeInTheDocument();
  });

  it("crea un canal nuevo", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/support-channels" && !options) return Promise.resolve([]);
      if (path === "/support-channels" && options?.method === "POST") return Promise.resolve({ id: "c1", type: "WHATSAPP", handle: "50699998888", isActive: false });
      return Promise.reject(new Error(`ruta no mockeada: ${path} ${options?.method ?? "GET"}`));
    });
    const user = userEvent.setup();
    const { invalidateSpy } = renderScreen();

    await waitFor(() => expect(screen.getByLabelText(copy.support.handleLabel)).toBeInTheDocument());
    await user.type(screen.getByLabelText(copy.support.handleLabel), "50699998888");
    await user.click(screen.getByRole("button", { name: copy.support.createButton }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
      "/support-channels",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ type: "WHATSAPP", handle: "50699998888" }) }),
    ));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["support-channels"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["public", "support-channel"] });
  });

  it("activar un canal inactivo llama al PATCH correcto", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/support-channels" && !options) return Promise.resolve([{ id: "c1", type: "TELEGRAM", handle: "verixc_soporte", isActive: false }]);
      if (path === "/support-channels/c1" && options?.method === "PATCH") return Promise.resolve({ id: "c1", type: "TELEGRAM", handle: "verixc_soporte", isActive: true });
      return Promise.reject(new Error(`ruta no mockeada: ${path} ${options?.method ?? "GET"}`));
    });
    const user = userEvent.setup();
    const { invalidateSpy } = renderScreen();

    await waitFor(() => expect(screen.getByText("verixc_soporte")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: copy.support.activateButton }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
      "/support-channels/c1",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ isActive: true }) }),
    ));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["support-channels"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["public", "support-channel"] });
  });

  it("activar un canal no desactiva a los demás — pueden quedar varios activos a la vez", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/support-channels" && !options) {
        return Promise.resolve([
          { id: "c1", type: "WHATSAPP", handle: "50688887777", isActive: false },
          { id: "c2", type: "TELEGRAM", handle: "verixc_soporte", isActive: true },
        ]);
      }
      if (path === "/support-channels/c1" && options?.method === "PATCH") {
        return Promise.resolve({ id: "c1", type: "WHATSAPP", handle: "50688887777", isActive: true });
      }
      return Promise.reject(new Error(`ruta no mockeada: ${path} ${options?.method ?? "GET"}`));
    });
    const user = userEvent.setup();
    renderScreen();

    await waitFor(() => expect(screen.getByText("50688887777")).toBeInTheDocument());
    expect(screen.getAllByText(copy.support.activeBadge)).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: copy.support.activateButton }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
      "/support-channels/c1",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ isActive: true }) }),
    ));
    // Activar WhatsApp nunca dispara ninguna petición sobre Telegram (c2) —
    // confirma que no hay lógica de exclusión mutua en el cliente.
    expect(apiFetch).not.toHaveBeenCalledWith("/support-channels/c2", expect.objectContaining({ method: "PATCH" }));
  });

  it("desactivar un canal activo invalida también la query pública de soporte", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/support-channels" && !options) return Promise.resolve([{ id: "c1", type: "WHATSAPP", handle: "50688887777", isActive: true }]);
      if (path === "/support-channels/c1" && options?.method === "PATCH") return Promise.resolve({ id: "c1", type: "WHATSAPP", handle: "50688887777", isActive: false });
      return Promise.reject(new Error(`ruta no mockeada: ${path} ${options?.method ?? "GET"}`));
    });
    const user = userEvent.setup();
    const { invalidateSpy } = renderScreen();

    await waitFor(() => expect(screen.getByText("50688887777")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: copy.support.deactivateButton }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
      "/support-channels/c1",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ isActive: false }) }),
    ));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["support-channels"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["public", "support-channel"] });
  });

  it("eliminar un canal invalida también la query pública de soporte", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/support-channels" && !options) return Promise.resolve([{ id: "c1", type: "WHATSAPP", handle: "50688887777", isActive: false }]);
      if (path === "/support-channels/c1" && options?.method === "DELETE") return Promise.resolve(undefined);
      return Promise.reject(new Error(`ruta no mockeada: ${path} ${options?.method ?? "GET"}`));
    });
    const user = userEvent.setup();
    const { invalidateSpy } = renderScreen();

    await waitFor(() => expect(screen.getByText("50688887777")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: copy.support.deleteButton }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith("/support-channels/c1", { method: "DELETE" }));
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["support-channels"] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["public", "support-channel"] });
  });
});
