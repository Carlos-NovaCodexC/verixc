import { ResendNotificationAdapter } from "./resend-notification.adapter";

describe("ResendNotificationAdapter", () => {
  it("envía un email con asunto y cuerpo describiendo el evento", async () => {
    const send = jest.fn().mockResolvedValue({ data: { id: "email-1" }, error: null });
    const fakeResendClient = { emails: { send } };
    const adapter = new ResendNotificationAdapter(
      fakeResendClient as never,
      "alerts@verixc.local",
      "super-admin@verixc.local",
    );

    await adapter.sendSecurityAlert({
      type: "BACKUP_CODE_USED",
      userEmail: "operador@verixc.local",
      occurredAt: new Date("2026-07-27T12:00:00Z"),
    });

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "alerts@verixc.local",
        to: "super-admin@verixc.local",
        subject: expect.stringContaining("código de respaldo"),
      }),
    );
  });

  it("no lanza y hace no-op con console.warn si el cliente es null (RESEND_API_KEY no configurada)", async () => {
    const consoleWarnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const adapter = new ResendNotificationAdapter(null, "alerts@verixc.local", "super-admin@verixc.local");

    await expect(
      adapter.sendSecurityAlert({
        type: "BACKUP_CODE_USED",
        userEmail: "operador@verixc.local",
        occurredAt: new Date("2026-07-27T12:00:00Z"),
      }),
    ).resolves.toBeUndefined();

    expect(consoleWarnSpy).toHaveBeenCalledWith(expect.stringContaining("RESEND_API_KEY no configurada"));

    consoleWarnSpy.mockRestore();
  });
});
