import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { API_URL, apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { EventAuditScreen } from "./EventAuditScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/participar/c1/e1/auditoria"]}>
        <Routes>
          <Route path="/participar/:campaignId/:eventId/auditoria" element={<EventAuditScreen />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const basePendingData = {
  eventId: "e1", campaignId: "c1", campaignName: "Festival Cripto", eventName: "Evento 1",
  eventDate: "2026-12-01T20:00:00.000Z", selectionMethod: "BLOCKCHAIN",
  liveApprovedParticipantCount: 5, pdfReportStatus: "pendiente_cierre_ventas", pdfReport: null,
  wallets: [], draw: null, attemptHistory: [], winner: null,
};

describe("EventAuditScreen", () => {
  it("muestra el estado pendiente de cierre de ventas y el conteo en tiempo real", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) => {
      if (path === "/public/audit/events/e1") return Promise.resolve(basePendingData);
      throw new Error(`ruta no mockeada: ${path}`);
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText(copy.publicAudit.pendingCutoffNote)).toBeInTheDocument());
    expect(screen.getByText(copy.publicAudit.liveParticipantsLabel(5))).toBeInTheDocument();
  });

  it("muestra el PDF oficial, su hash, el ganador y la entrega cuando ya están disponibles", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) => {
      if (path === "/public/audit/events/e1") {
        return Promise.resolve({
          ...basePendingData, pdfReportStatus: "disponible",
          pdfReport: { pdfUrl: "/uploads/events/e1/audit-reports/x.pdf", pdfSha256: "a".repeat(64), generatedAt: "2026-11-01T00:00:00.000Z", participantCount: 3 },
          draw: {
            method: "BLOCKCHAIN", status: "COMPLETADO", winningNumber: "07", blockNumber: "123456", blockHash: "0xabc",
            sha256Hash: "deadbeef", formulaDescription: "sha256(blockHash + eventId) mod 10^digitCount",
            lotteryName: null, officialUrl: null, screenshotUrl: null,
          },
          winner: {
            publicName: "Ana Pérez", numbers: [7], quantity: 1,
            prizeDelivery: { destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xdeliveryhash", deliveredAt: "2026-08-01T12:00:00.000Z", verifiedOnChain: true, verifiedBlockNumber: "900", verifiedAmount: "100" },
          },
        });
      }
      throw new Error(`ruta no mockeada: ${path}`);
    });
    renderScreen();

    await waitFor(() => expect(screen.getByText("a".repeat(64))).toBeInTheDocument());
    expect(screen.getByRole("link", { name: copy.publicAudit.downloadPdfButton })).toHaveAttribute(
      "href",
      `${API_URL}/uploads/events/e1/audit-reports/x.pdf`,
    );
    expect(screen.getByText("Ana Pérez")).toBeInTheDocument();
    expect(screen.getByText("0xdeliveryhash")).toBeInTheDocument();
    expect(screen.getByText("0x1111111111111111111111111111111111111111")).toBeInTheDocument();
    expect(screen.getByText(new RegExp(copy.chain.verifiedSeal))).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /ver en bscscan/i })).toHaveLength(3); // bloque + wallet + tx
    expect(screen.getAllByRole("link", { name: /ver en bscscan/i })[0]).toHaveAttribute("href", expect.stringContaining("/block/0xabc"));
  });

  it("el formulario de verificación llama a POST /public/audit/verify-pdf y muestra el resultado", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string, options?: RequestInit) => {
      if (path === "/public/audit/events/e1" && !options) return Promise.resolve(basePendingData);
      if (path === "/public/audit/verify-pdf" && options?.method === "POST") return Promise.resolve({ authentic: true, eventId: "e1", campaignName: "Festival Cripto", eventName: "Evento 1", generatedAt: "2026-11-01T00:00:00.000Z", participantCount: 3 });
      throw new Error(`ruta no mockeada: ${path} ${options?.method ?? "GET"}`);
    });
    const user = userEvent.setup();
    renderScreen();
    await waitFor(() => expect(screen.getByLabelText(copy.publicAudit.verifyFileLabel)).toBeInTheDocument());

    const file = new File(["%PDF-1.4 contenido"], "documento.pdf", { type: "application/pdf" });
    await user.upload(screen.getByLabelText(copy.publicAudit.verifyFileLabel), file);
    await user.click(screen.getByRole("button", { name: copy.publicAudit.verifyButton }));

    await waitFor(() => expect(screen.getByText(copy.publicAudit.verifyAuthenticResult)).toBeInTheDocument());
    expect(apiFetch).toHaveBeenCalledWith("/public/audit/verify-pdf", expect.objectContaining({ method: "POST" }));
  });
});
