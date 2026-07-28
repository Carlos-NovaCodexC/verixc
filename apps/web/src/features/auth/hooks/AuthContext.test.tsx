import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../../shared/api/http-client")>(
    "../../../shared/api/http-client",
  );
  return { ...actual, apiFetch: vi.fn(), setAccessToken: vi.fn() };
});

import { apiFetch } from "../../../shared/api/http-client";
import { AuthProvider, useAuth } from "./AuthContext";

function StatusProbe() {
  const { status } = useAuth();
  return <span>{status}</span>;
}

describe("AuthProvider", () => {
  it("pasa a AUTHENTICATED si el refresh silencioso al montar tiene éxito", async () => {
    const fakeToken = `header.${btoa(JSON.stringify({ sub: "user-1", role: "SUPER_ADMIN" }))}.sig`;
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({ accessToken: fakeToken });

    render(
      <AuthProvider>
        <StatusProbe />
      </AuthProvider>,
    );

    expect(screen.getByText("LOADING")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("AUTHENTICATED")).toBeInTheDocument());
  });

  it("pasa a UNAUTHENTICATED si el refresh silencioso falla", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("401"));

    render(
      <AuthProvider>
        <StatusProbe />
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByText("UNAUTHENTICATED")).toBeInTheDocument());
  });
});
