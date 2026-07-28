import { FormEvent, useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import QRCode from "qrcode";
import { apiFetch } from "../../../shared/api/http-client";
import { useAuth } from "../hooks/AuthContext";
import { BackupCodesReveal } from "./BackupCodesReveal";

interface EnrollResponse {
  secret: string;
  otpAuthUri: string;
}

interface ConfirmResponse {
  accessToken: string;
  backupCodes: string[];
}

export function EnrollTotpScreen() {
  const { pendingAuthToken, setAuthenticated } = useAuth();
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [confirmed, setConfirmed] = useState<ConfirmResponse | null>(null);
  const [enrollError, setEnrollError] = useState(false);
  const enrollRequested = useRef(false);

  useEffect(() => {
    if (enrollRequested.current) return;
    enrollRequested.current = true;

    apiFetch<EnrollResponse>("/auth/2fa/enroll", {
      method: "POST",
      body: JSON.stringify({ pendingAuthToken }),
    })
      .then(async (data) => {
        setSecret(data.secret);
        setQrDataUrl(await QRCode.toDataURL(data.otpAuthUri));
      })
      .catch(() => setEnrollError(true));
  }, [pendingAuthToken]);

  const confirmMutation = useMutation({
    mutationFn: () =>
      apiFetch<ConfirmResponse>("/auth/2fa/enroll/confirm", {
        method: "POST",
        body: JSON.stringify({ pendingAuthToken, code }),
      }),
    onSuccess: (data) => setConfirmed(data),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    confirmMutation.mutate();
  }

  if (confirmed) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-surface px-4">
        <div className="w-full max-w-md rounded-card bg-surface-secondary p-8">
          <BackupCodesReveal
            codes={confirmed.backupCodes}
            onAcknowledge={() => setAuthenticated(confirmed.accessToken)}
          />
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4">
      <div className="w-full max-w-sm rounded-card bg-surface-secondary p-8">
        <h1 className="mb-4 text-xl font-bold text-text-primary">Activa la verificación en dos pasos</h1>
        {enrollError ? (
          <p className="mb-4 text-sm text-danger">No se pudo generar el código de verificación. Vuelve a intentarlo desde el inicio de sesión.</p>
        ) : qrDataUrl ? (
          <img src={qrDataUrl} alt="Código QR para Google Authenticator" className="mx-auto mb-4 h-48 w-48" />
        ) : (
          <p className="mb-4 text-sm text-text-secondary">Generando código…</p>
        )}
        {secret && (
          <p className="mb-4 break-all text-center text-xs text-text-secondary">Código manual: {secret}</p>
        )}
        <form onSubmit={handleSubmit}>
          <label className="mb-1 block text-sm text-text-secondary" htmlFor="code">
            Código de 6 dígitos
          </label>
          <input
            id="code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
            required
          />
          {confirmMutation.isError && <p className="mb-4 text-sm text-danger">Código inválido.</p>}
          <button
            type="submit"
            disabled={confirmMutation.isPending}
            className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
          >
            Confirmar
          </button>
        </form>
      </div>
    </main>
  );
}
