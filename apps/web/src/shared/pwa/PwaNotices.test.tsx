import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const updateState = { needRefresh: false, updateServiceWorker: vi.fn() };
vi.mock("./use-pwa-update", () => ({
  usePwaUpdate: () => ({ needRefresh: updateState.needRefresh, update: updateState.updateServiceWorker, dismiss: vi.fn() }),
}));

import { copy } from "../copy";
import { InstallPrompt } from "./InstallPrompt";
import { OfflineBanner } from "./OfflineBanner";
import { UpdateNotice } from "./UpdateNotice";

describe("OfflineBanner", () => {
  it("avisa cuando se pierde la conexión y desaparece al volver", () => {
    render(<OfflineBanner />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    act(() => { window.dispatchEvent(new Event("offline")); });
    expect(screen.getByRole("status")).toHaveTextContent(copy.pwa.offline);
    act(() => { window.dispatchEvent(new Event("online")); });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("UpdateNotice", () => {
  beforeEach(() => { updateState.updateServiceWorker.mockReset(); });

  it("no muestra nada si no hay versión nueva", () => {
    updateState.needRefresh = false;
    render(<UpdateNotice />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("con versión nueva ofrece actualizar (la persona decide, no se recarga sola)", async () => {
    updateState.needRefresh = true;
    render(<UpdateNotice />);
    expect(screen.getByRole("status")).toHaveTextContent(copy.pwa.updateAvailable);
    expect(updateState.updateServiceWorker).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: copy.pwa.updateButton }));
    expect(updateState.updateServiceWorker).toHaveBeenCalled();
  });
});

describe("InstallPrompt", () => {
  beforeEach(() => localStorage.clear());

  function fireInstallEvent() {
    const prompt = vi.fn().mockResolvedValue(undefined);
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: "accepted" }) });
    act(() => { window.dispatchEvent(event); });
    return { prompt, event };
  }

  it("no aparece hasta que el navegador permite instalar; al pulsar «Instalar» abre el diálogo nativo", async () => {
    render(<InstallPrompt />);
    expect(screen.queryByRole("button", { name: copy.pwa.installButton })).not.toBeInTheDocument();
    const { prompt, event } = fireInstallEvent();
    expect(event.defaultPrevented).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: copy.pwa.installButton }));
    expect(prompt).toHaveBeenCalled();
  });

  it("«Ahora no» lo oculta y no vuelve a molestar", async () => {
    const { unmount } = render(<InstallPrompt />);
    fireInstallEvent();
    await userEvent.click(screen.getByRole("button", { name: copy.pwa.installDismiss }));
    expect(screen.queryByRole("button", { name: copy.pwa.installButton })).not.toBeInTheDocument();
    unmount();
    render(<InstallPrompt />);
    fireInstallEvent();
    expect(screen.queryByRole("button", { name: copy.pwa.installButton })).not.toBeInTheDocument();
  });
});
