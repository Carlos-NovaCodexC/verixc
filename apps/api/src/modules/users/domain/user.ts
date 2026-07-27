import { Role } from "@verixc/shared";

export interface NewUser {
  email: string;
  passwordHash: string;
  role: Role;
  mustChangePassword?: boolean;
}

export interface UpdatableUserFields {
  passwordHash: string;
  totpSecret: string | null;
  totpEnabled: boolean;
  mustChangePassword: boolean;
  isActive: boolean;
  lastLoginAt: Date;
}

export interface User extends NewUser {
  id: string;
  totpSecret: string | null;
  totpEnabled: boolean;
  mustChangePassword: boolean;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(email: string): void {
  if (!EMAIL_PATTERN.test(email)) {
    throw new Error("email inválido");
  }
}
