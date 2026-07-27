import { createAuditLogEntry } from "./audit-log-entry";

describe("createAuditLogEntry", () => {
  it("crea una entrada válida", () => {
    const entry = createAuditLogEntry({
      actorUserId: "user-1",
      action: "LOGIN_SUCCESS",
      entityType: "User",
      entityId: "user-1",
    });
    expect(entry.action).toBe("LOGIN_SUCCESS");
  });

  it("rechaza una acción vacía", () => {
    expect(() =>
      createAuditLogEntry({ actorUserId: null, action: "", entityType: "User", entityId: null }),
    ).toThrow("action no puede estar vacío");
  });
});
