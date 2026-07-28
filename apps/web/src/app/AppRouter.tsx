import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { LoginScreen } from "../features/auth/screens/LoginScreen";
import { ChangePasswordScreen } from "../features/auth/screens/ChangePasswordScreen";
import { EnrollTotpScreen } from "../features/auth/screens/EnrollTotpScreen";
import { VerifyTotpScreen } from "../features/auth/screens/VerifyTotpScreen";
import { Gate } from "./Gate";

export function AppRouter() {
  return (
    <BrowserRouter>
      <Gate>
        <Routes>
          <Route path="/login" element={<LoginScreen />} />
          <Route path="/change-password" element={<ChangePasswordScreen />} />
          <Route path="/2fa/enroll" element={<EnrollTotpScreen />} />
          <Route path="/2fa/verify" element={<VerifyTotpScreen />} />
          <Route path="/" element={<p className="p-8 text-text-secondary">Cargando aplicación…</p>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Gate>
    </BrowserRouter>
  );
}
