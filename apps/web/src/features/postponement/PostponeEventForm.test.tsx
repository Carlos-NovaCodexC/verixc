import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../shared/api/http-client";
import { PostponeEventForm } from "./PostponeEventForm";

function renderForm() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <PostponeEventForm campaignId="c1" eventId="e1" currentDate="2027-01-10T20:00:00Z" />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.restoreAllMocks());

describe("PostponeEventForm", () => {
  it("exige motivo de al menos 10 caracteres y confirma antes de enviar la nueva fecha", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({});
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderForm();
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Posponer sorteo" }));
    // La fecha actual se muestra en hora de Colombia, igual que la pantalla pública.
    expect(screen.getByText(/10 de enero de 2027/)).toBeInTheDocument();
    expect(screen.getByText(/15:00/)).toBeInTheDocument();
    const submit = screen.getByRole("button", { name: "Posponer" });
    expect(submit).toBeDisabled();

    await user.type(screen.getByLabelText("Nueva fecha y hora (hora de Colombia)"), "2027-01-17T20:00");
    await user.type(screen.getByLabelText("Motivo"), "corto");
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText("Motivo"), " pero ya suficiente");
    expect(submit).toBeEnabled();

    await user.click(submit);
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    const [path, init] = (apiFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(path).toBe("/campaigns/c1/events/e1/postpone");
    expect(JSON.parse(init.body).reason).toBe("corto pero ya suficiente");
    // La hora escrita es hora de Colombia (UTC−5): 20:00 allá = 01:00 UTC del día siguiente.
    expect(JSON.parse(init.body).newDate).toBe("2027-01-18T01:00:00.000Z");
  });

  it("no envía nada si se cancela la confirmación", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderForm();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Posponer sorteo" }));
    await user.type(screen.getByLabelText("Nueva fecha y hora (hora de Colombia)"), "2027-01-17T20:00");
    await user.type(screen.getByLabelText("Motivo"), "motivo suficientemente largo");
    await user.click(screen.getByRole("button", { name: "Posponer" }));
    expect(apiFetch).not.toHaveBeenCalled();
  });
});
