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

  it("envía el correo de cambio de wallet receptora con eventName/previousAddress/newAddress en el cuerpo", async () => {
    const send = jest.fn().mockResolvedValue({ data: { id: "email-2" }, error: null });
    const fakeResendClient = { emails: { send } };
    const adapter = new ResendNotificationAdapter(
      fakeResendClient as never,
      "alerts@verixc.local",
      "super-admin@verixc.local",
    );

    await adapter.sendSecurityAlert({
      type: "RECEIVING_WALLET_CHANGED",
      userEmail: "admin@verixc.local",
      occurredAt: new Date("2026-07-30T12:00:00Z"),
      eventId: "event-1",
      eventName: "Sorteo de prueba",
      previousAddress: null,
      newAddress: "0x55d398326f99059fF775485246999027B3197955",
    });

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "alerts@verixc.local",
        to: "super-admin@verixc.local",
        subject: expect.stringContaining("wallet receptora"),
        text: expect.stringContaining("Sorteo de prueba"),
      }),
    );
    const body = send.mock.calls[0][0].text as string;
    expect(body).toContain("(sin configurar)");
    expect(body).toContain("0x55d398326f99059fF775485246999027B3197955");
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
