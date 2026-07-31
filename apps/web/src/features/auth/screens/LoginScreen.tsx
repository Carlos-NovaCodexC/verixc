import { FormEvent, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiFetch } from "../../../shared/api/http-client";
import { copy } from "../../../shared/copy";
import { AuthStatus, useAuth } from "../hooks/AuthContext";
import { Button } from "../../../shared/components/ui/button";
import { Card, CardContent } from "../../../shared/components/ui/card";
import { Input } from "../../../shared/components/ui/input";
import { Label } from "../../../shared/components/ui/label";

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
      <Card className="w-full max-w-sm">
        <CardContent className="pt-6">
          <form onSubmit={handleSubmit}>
            <h1 className="mb-6 bg-brand-gradient bg-clip-text text-2xl font-bold text-transparent">
              {copy.login.title}
            </h1>
            <div className="mb-4">
              <Label htmlFor="email">{copy.login.emailLabel}</Label>
              <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="mb-4">
              <Label htmlFor="password">{copy.login.passwordLabel}</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            {mutation.isError && <p className="mb-4 text-sm text-danger">{copy.login.invalidCredentials}</p>}
            <Button type="submit" disabled={mutation.isPending} className="w-full">
              {mutation.isPending ? copy.login.submitting : copy.login.submit}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
