import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { QueryProvider } from "./app/QueryProvider";
import { AuthProvider } from "./features/auth/hooks/AuthContext";
import { detectLocale, setLocale } from "./shared/i18n";
import { LocaleBoundary } from "./shared/i18n/LocaleBoundary";
import { OfflineBanner } from "./shared/pwa/OfflineBanner";
import { UpdateNotice } from "./shared/pwa/UpdateNotice";
import "./index.css";

setLocale(detectLocale(navigator.languages ?? [navigator.language]));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryProvider>
      <AuthProvider>
        <LocaleBoundary>
          <OfflineBanner />
          <App />
          <UpdateNotice />
        </LocaleBoundary>
      </AuthProvider>
    </QueryProvider>
  </StrictMode>,
);
