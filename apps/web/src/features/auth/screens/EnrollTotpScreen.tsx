import { FormEvent, useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import QRCode from "qrcode";
import { apiFetch } from "../../../shared/api/http-client";
import { copy } from "../../../shared/copy";
import { useAuth } from "../hooks/AuthContext";
import { BackupCodesReveal } from "./BackupCodesReveal";
import { Button } from "../../../shared/components/ui/button";
import { Card, CardContent } from "../../../shared/components/ui/card";
import { Input } from "../../../shared/components/ui/input";
import { Label } from "../../../shared/components/ui/label";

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
        <Card className="w-full max-w-md">
          <CardContent className="pt-6">
            <BackupCodesReveal
              codes={confirmed.backupCodes}
              onAcknowledge={() => setAuthenticated(confirmed.accessToken)}
            />
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4">
      <Card className="w-full max-w-sm">
        <CardContent className="pt-6">
          <h1 className="mb-4 text-xl font-bold text-text-primary">{copy.enrollTotp.title}</h1>
          {enrollError ? (
            <p className="mb-4 text-sm text-danger">{copy.enrollTotp.enrollError}</p>
          ) : qrDataUrl ? (
            <img src={qrDataUrl} alt={copy.enrollTotp.qrAlt} className="mx-auto mb-4 h-48 w-48" />
          ) : (
            <p className="mb-4 text-sm text-text-secondary">{copy.enrollTotp.generatingCode}</p>
          )}
          {secret && (
            <p className="mb-4 break-all text-center text-xs text-text-secondary">{copy.enrollTotp.manualCode(secret)}</p>
          )}
          <form onSubmit={handleSubmit}>
            <div className="mb-4">
              <Label htmlFor="code">{copy.enrollTotp.codeLabel}</Label>
              <Input id="code" value={code} onChange={(e) => setCode(e.target.value)} required />
            </div>
            {confirmMutation.isError && <p className="mb-4 text-sm text-danger">{copy.enrollTotp.invalidCode}</p>}
            <Button type="submit" disabled={confirmMutation.isPending} className="w-full">
              {copy.enrollTotp.submit}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
