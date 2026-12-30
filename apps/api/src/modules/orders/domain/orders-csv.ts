export interface OrderExportRow {
  orderId: string;
  createdAt: Date;
  publicName: string;
  whatsapp: string;
  telegram: string | null;
  status: string;
  numbers: number[];
  totalValue: number;
  payableAmount: number | null;
  currency: string;
  paymentTxHash: string | null;
}

const HEADER = ["orden", "fecha", "apodo", "whatsapp", "telegram", "estado", "numeros", "total", "monto_a_pagar", "moneda", "hash_pago"];

function cell(value: string | number | null): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  // Evita la inyección de fórmulas al abrir el CSV en Excel/Sheets.
  const looksLikePhone = /^\+[\d\s()-]+$/.test(text); // +57 300 000 0000 no es una fórmula
  if (!looksLikePhone && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function buildOrdersCsv(rows: OrderExportRow[]): string {
  const lines = rows.map((r) =>
    [r.orderId, r.createdAt.toISOString(), r.publicName, r.whatsapp, r.telegram, r.status, r.numbers.join(" "), r.totalValue, r.payableAmount, r.currency, r.paymentTxHash]
      .map(cell).join(","),
  );
  return [HEADER.join(","), ...lines].join("\r\n");
}
