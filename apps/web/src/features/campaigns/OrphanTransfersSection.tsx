import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../../shared/api/http-client";
import { ChainValue } from "../../shared/components/ChainValue";
import { Card, CardContent } from "../../shared/components/ui/card";
import { copy } from "../../shared/copy";

interface OrphanTransfer {
  id: string;
  txHash: string;
  amount: string;
  fromAddress: string;
  note: string | null;
  createdAt: string;
}

/** Transferencias recibidas que el sistema no pudo asociar a una orden (monto distinto, pago tardío…). */
export function OrphanTransfersSection() {
  const query = useQuery({
    queryKey: ["payments", "orphan-transfers"],
    queryFn: () => apiFetch<OrphanTransfer[]>("/payments/incoming-transfers/orphans"),
    refetchInterval: 30_000,
  });
  const rows = Array.isArray(query.data) ? query.data : [];

  return (
    <section className="mb-6">
      <h2 className="mb-1 text-sm font-semibold text-text-secondary">{copy.payments.orphanTitle}</h2>
      <p className="mb-2 text-xs text-text-secondary">{copy.payments.orphanHelp}</p>
      {rows.length === 0 && <p className="text-sm text-text-secondary">{copy.payments.orphanEmpty}</p>}
      <div className="space-y-3">
        {rows.map((row) => (
          <Card key={row.id}>
            <CardContent className="space-y-1 pt-6 text-xs text-text-secondary">
              <p className="text-sm text-text-primary">{row.amount} — {new Date(row.createdAt).toLocaleString()}</p>
              <div><span className="mr-2">{copy.payments.orphanTx}</span><ChainValue kind="tx" value={row.txHash} /></div>
              <div><span className="mr-2">{copy.payments.orphanFrom}</span><ChainValue kind="address" value={row.fromAddress} /></div>
              {row.note && <p>{row.note}</p>}
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  );
}
