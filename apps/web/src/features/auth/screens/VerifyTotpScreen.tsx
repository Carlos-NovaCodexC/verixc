import { FormEvent, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiFetch } from "../../../shared/api/http-client";
import { copy } from "../../../shared/copy";
import { useAuth } from "../hooks/AuthContext";
import { Button } from "../../../shared/components/ui/button";
import { Card, CardContent } from "../../../shared/components/ui/card";
import { Input } from "../../../shared/components/ui/input";
import { Label } from "../../../shared/components/ui/label";

export function VerifyTotpScreen() {
  const { pendingAuthToken, setAuthenticated } = useAuth();
  const [code, setCode] = useState("");

  const mutation = useMutation({
    mutationFn: () =>
      apiFetch<{ accessToken: string }>("/auth/2fa/verify", {
        method: "POST",
        body: JSON.stringify({ pendingAuthToken, code }),
      }),
    onSuccess: (data) => setAuthenticated(data.accessToken),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    mutation.mutate();
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4">
      <Card className="w-full max-w-sm">
        <CardContent className="pt-6">
          <form onSubmit={handleSubmit}>
            <h1 className="mb-6 text-xl font-bold text-text-primary">{copy.verifyTotp.title}</h1>
            <div className="mb-4">
              <Label htmlFor="code">{copy.verifyTotp.codeLabel}</Label>
              <Input id="code" value={code} onChange={(e) => setCode(e.target.value)} required />
            </div>
            {mutation.isError && <p className="mb-4 text-sm text-danger">{copy.verifyTotp.invalidCode}</p>}
            <Button type="submit" disabled={mutation.isPending} className="w-full">
              {mutation.isPending ? copy.verifyTotp.submitting : copy.verifyTotp.submit}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
