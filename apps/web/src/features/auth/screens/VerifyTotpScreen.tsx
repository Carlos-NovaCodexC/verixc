import { FormEvent, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiFetch } from "../../../shared/api/http-client";
import { copy } from "../../../shared/copy";
import { useAuth } from "../hooks/AuthContext";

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
      <form onSubmit={handleSubmit} className="w-full max-w-sm rounded-card bg-surface-secondary p-8">
        <h1 className="mb-6 text-xl font-bold text-text-primary">{copy.verifyTotp.title}</h1>
        <label className="mb-1 block text-sm text-text-secondary" htmlFor="code">
          {copy.verifyTotp.codeLabel}
        </label>
        <input
          id="code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
          required
        />
        {mutation.isError && <p className="mb-4 text-sm text-danger">{copy.verifyTotp.invalidCode}</p>}
        <button
          type="submit"
          disabled={mutation.isPending}
          className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
        >
          {mutation.isPending ? copy.verifyTotp.submitting : copy.verifyTotp.submit}
        </button>
      </form>
    </main>
  );
}
