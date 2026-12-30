import { buildOrdersCsv } from "./orders-csv";

const row = (over = {}) => ({
  orderId: "o1", createdAt: new Date("2026-12-30T10:00:00Z"), publicName: "Ana", whatsapp: "+57 300", telegram: null,
  status: "APROBADA", numbers: [5, 12], totalValue: 4, payableAmount: 4.0123, currency: "USDT_BEP20", paymentTxHash: "0xabc", ...over,
});

describe("buildOrdersCsv", () => {
  it("incluye encabezado en español y una fila por orden con los números unidos", () => {
    const lines = buildOrdersCsv([row()]).split("\r\n");
    expect(lines[0]).toBe("orden,fecha,apodo,whatsapp,telegram,estado,numeros,total,monto_a_pagar,moneda,hash_pago");
    expect(lines[1]).toBe("o1,2026-12-30T10:00:00.000Z,Ana,+57 300,,APROBADA,5 12,4,4.0123,USDT_BEP20,0xabc");
  });

  it("escapa comas, comillas y saltos de línea", () => {
    const line = buildOrdersCsv([row({ publicName: 'Ana, "la" mejor\nsí' })]).split("\r\n").slice(1).join("\r\n");
    expect(line).toContain('"Ana, ""la"" mejor\nsí"');
  });

  it("neutraliza fórmulas (=, +, -, @) para que Excel no las ejecute", () => {
    const csv = buildOrdersCsv([row({ publicName: "=HYPERLINK(\"x\")", telegram: "@user", whatsapp: "-1" })]);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'@user");
    expect(csv).toContain("'-1");
  });
});
