import { useCallback, useEffect, useRef, useState } from "react";

const HOUR_MS = 60 * 60 * 1000;

/**
 * Registro del service worker y aviso de versión nueva. La actualización la decide la persona
 * (nunca se recarga sola, para no interrumpir un pago en curso).
 */
export function usePwaUpdate() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.serviceWorker) return;
    let interval: ReturnType<typeof setInterval> | undefined;
    let cancelled = false;
    const hadController = Boolean(navigator.serviceWorker.controller);

    navigator.serviceWorker
      .register("/sw.js")
      .then((registration) => {
        if (cancelled) return;
        registrationRef.current = registration;
        if (hadController && registration.waiting) setNeedRefresh(true);
        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          worker?.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) setNeedRefresh(true);
          });
        });
        // Revisa si hay versión nueva cada hora mientras la app está abierta.
        interval = setInterval(() => void registration.update(), HOUR_MS);
      })
      .catch(() => undefined);

    let reloading = false;
    const onControllerChange = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    return () => {
      cancelled = true;
      if (interval) clearInterval(interval);
    };
  }, []);

  const update = useCallback(() => {
    registrationRef.current?.waiting?.postMessage({ type: "SKIP_WAITING" });
  }, []);
  const dismiss = useCallback(() => setNeedRefresh(false), []);

  return { needRefresh, update, dismiss };
}
