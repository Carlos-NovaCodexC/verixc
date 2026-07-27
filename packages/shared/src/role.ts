export enum Role {
  SUPER_ADMIN = "SUPER_ADMIN",
  OPERATOR = "OPERATOR",
}

export function isValidRole(value: string): value is Role {
  return Object.values(Role).includes(value as Role);
}
