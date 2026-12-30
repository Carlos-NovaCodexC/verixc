import { Logger } from "@nestjs/common";
import { Resend } from "resend";
import { ResendNotificationAdapter } from "./resend-notification.adapter";

describe("ResendNotificationAdapter.onModuleInit", () => {
  afterEach(() => jest.restoreAllMocks());

  it("avisa con Logger.warn al arrancar si falta RESEND_API_KEY (alertas de seguridad desactivadas)", () => {
    const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
    new ResendNotificationAdapter(null, "from@verixc.local", "admin@verixc.local").onModuleInit();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("RESEND_API_KEY"));
  });

  it("no avisa si el cliente de email está configurado", () => {
    const warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
    new ResendNotificationAdapter({} as Resend, "from@verixc.local", "admin@verixc.local").onModuleInit();
    expect(warn).not.toHaveBeenCalled();
  });
});
