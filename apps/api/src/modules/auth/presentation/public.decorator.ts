import { SetMetadata } from "@nestjs/common";

export const IS_PUBLIC_KEY = "isPublic";
/**
 * Marca un endpoint como público de forma explícita (sin sesión de usuario).
 * RolesGuard deniega por defecto todo endpoint que no declare @Roles(...) ni @Public().
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
