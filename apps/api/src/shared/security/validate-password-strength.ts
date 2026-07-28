export function validatePasswordStrength(password: string): void {
  if (password.length < 12) {
    throw new Error("la contraseña debe tener mínimo 12 caracteres");
  }
}
