import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { QueryProvider } from "./app/QueryProvider";
import { AuthProvider } from "./features/auth/hooks/AuthContext";
import { OfflineBanner } from "./shared/pwa/OfflineBanner";
import { UpdateNotice } from "./shared/pwa/UpdateNotice";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryProvider>
      <AuthProvider>
        <OfflineBanner />
        <App />
        <UpdateNotice />
      </AuthProvider>
    </QueryProvider>
  </StrictMode>,
);
