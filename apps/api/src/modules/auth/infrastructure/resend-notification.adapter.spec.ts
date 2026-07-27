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
});
