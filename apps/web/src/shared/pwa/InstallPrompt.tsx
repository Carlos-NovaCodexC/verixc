import { useEffect, useState } from "react";
import { copy } from "../copy";
import { Button } from "../components/ui/button";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISSED_KEY = "verixc.installDismissed";

function wasDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

/** Invita a instalar la app cuando el navegador lo permite (Chrome/Edge/Android). Respeta «Ahora no». */
export function InstallPrompt() {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (wasDismissed()) return;
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstallEvent(null);
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!installEvent) return null;

  async function install() {
    await installEvent!.prompt();
    setInstallEvent(null);
  }
  function dismiss() {
    try {
      localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // sin almacenamiento: solo se oculta en esta sesión
    }
    setInstallEvent(null);
  }

  return (
    <div className="mx-auto mb-4 flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-card border border-white/[0.08] bg-surface-secondary p-4">
      <p className="text-sm text-text-primary">{copy.pwa.installText}</p>
      <div className="flex gap-2">
        <Button size="sm" onClick={install}>{copy.pwa.installButton}</Button>
        <Button size="sm" variant="secondary" onClick={dismiss}>{copy.pwa.installDismiss}</Button>
      </div>
    </div>
  );
}
