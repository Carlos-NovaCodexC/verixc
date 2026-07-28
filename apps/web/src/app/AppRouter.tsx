import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { LoginScreen } from "../features/auth/screens/LoginScreen";
import { Gate } from "./Gate";

export function AppRouter() {
  return (
    <BrowserRouter>
      <Gate>
        <Routes>
          <Route path="/login" element={<LoginScreen />} />
          <Route path="/" element={<p className="p-8 text-text-secondary">Cargando aplicación…</p>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Gate>
    </BrowserRouter>
  );
}
