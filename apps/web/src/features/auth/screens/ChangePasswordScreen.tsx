import { FormEvent, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiFetch } from "../../../shared/api/http-client";
import { AuthStatus, useAuth } from "../hooks/AuthContext";

interface ChangePasswordResponse {
  status: AuthStatus;
  pendingAuthToken: string;
}

export function ChangePasswordScreen() {
  const { pendingAuthToken, setPendingAuth } = useAuth();
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [mismatchError, setMismatchError] = useState(false);

  const mutation = useMutation({
    mutationFn: () =>
      apiFetch<ChangePasswordResponse>("/auth/password/change", {
        method: "POST",
        body: JSON.stringify({ pendingAuthToken, newPassword }),
      }),
    onSuccess: (data) => setPendingAuth(data.pendingAuthToken, data.status),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      setMismatchError(true);
      return;
    }
    setMismatchError(false);
    mutation.mutate();
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4">
      <form onSubmit={handleSubmit} className="w-full max-w-sm rounded-card bg-surface-secondary p-8">
        <h1 className="mb-2 text-xl font-bold text-text-primary">Establece una nueva contraseña</h1>
        <p className="mb-6 text-sm text-text-secondary">Tu contraseña temporal debe cambiarse antes de continuar.</p>
        <label className="mb-1 block text-sm text-text-secondary" htmlFor="newPassword">
          Nueva contraseña
        </label>
        <input
          id="newPassword"
          type="password"
          minLength={12}
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
          required
        />
        <label className="mb-1 block text-sm text-text-secondary" htmlFor="confirmPassword">
          Confirmar contraseña
        </label>
        <input
          id="confirmPassword"
          type="password"
          minLength={12}
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
          required
        />
        {mismatchError && <p className="mb-4 text-sm text-danger">Las contraseñas no coinciden.</p>}
        {mutation.isError && <p className="mb-4 text-sm text-danger">No se pudo actualizar la contraseña.</p>}
        <button
          type="submit"
          disabled={mutation.isPending}
          className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
        >
          {mutation.isPending ? "Guardando…" : "Continuar"}
        </button>
      </form>
    </main>
  );
}
