import { FormEvent, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiFetch } from "../../../shared/api/http-client";
import { copy } from "../../../shared/copy";
import { AuthStatus, useAuth } from "../hooks/AuthContext";
import { Button } from "../../../shared/components/ui/button";
import { Card, CardContent } from "../../../shared/components/ui/card";
import { Input } from "../../../shared/components/ui/input";
import { Label } from "../../../shared/components/ui/label";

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
      <Card className="w-full max-w-sm">
        <CardContent className="pt-6">
          <form onSubmit={handleSubmit}>
            <h1 className="mb-2 text-xl font-bold text-text-primary">{copy.changePassword.title}</h1>
            <p className="mb-6 text-sm text-text-secondary">{copy.changePassword.subtitle}</p>
            <div className="mb-4">
              <Label htmlFor="newPassword">{copy.changePassword.newPasswordLabel}</Label>
              <Input
                id="newPassword"
                type="password"
                minLength={12}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>
            <div className="mb-4">
              <Label htmlFor="confirmPassword">{copy.changePassword.confirmPasswordLabel}</Label>
              <Input
                id="confirmPassword"
                type="password"
                minLength={12}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>
            {mismatchError && <p className="mb-4 text-sm text-danger">{copy.changePassword.mismatchError}</p>}
            {mutation.isError && <p className="mb-4 text-sm text-danger">{copy.changePassword.genericError}</p>}
            <Button type="submit" disabled={mutation.isPending} className="w-full">
              {mutation.isPending ? copy.changePassword.submitting : copy.changePassword.submit}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
