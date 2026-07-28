import { FormEvent, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiFetch } from "../../../shared/api/http-client";
import { copy } from "../../../shared/copy";
import { AuthStatus, useAuth } from "../hooks/AuthContext";

interface LoginResponse {
  status: AuthStatus;
  pendingAuthToken: string;
}

export function LoginScreen() {
  const { setPendingAuth } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const mutation = useMutation({
    mutationFn: () =>
      apiFetch<LoginResponse>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
    onSuccess: (data) => setPendingAuth(data.pendingAuthToken, data.status),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    mutation.mutate();
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4">
      <form onSubmit={handleSubmit} className="w-full max-w-sm rounded-card bg-surface-secondary p-8">
        <h1 className="mb-6 bg-brand-gradient bg-clip-text text-2xl font-bold text-transparent">
          {copy.login.title}
        </h1>
        <label className="mb-1 block text-sm text-text-secondary" htmlFor="email">
          {copy.login.emailLabel}
        </label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
          required
        />
        <label className="mb-1 block text-sm text-text-secondary" htmlFor="password">
          {copy.login.passwordLabel}
        </label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mb-4 w-full rounded border border-white/10 bg-surface px-3 py-2 text-text-primary"
          required
        />
        {mutation.isError && <p className="mb-4 text-sm text-danger">{copy.login.invalidCredentials}</p>}
        <button
          type="submit"
          disabled={mutation.isPending}
          className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
        >
          {mutation.isPending ? copy.login.submitting : copy.login.submit}
        </button>
      </form>
    </main>
  );
}
