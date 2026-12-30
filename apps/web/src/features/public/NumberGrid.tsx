import { useEffect, useState } from "react";
import { copy } from "../../shared/copy";
import { cn } from "../../shared/lib/utils";

interface Props {
  digitCount: number;
  maxBuyersPerNumber: number;
  occupancy: { number: number; count: number }[];
  selected: number[];
  onToggle: (number: number) => void;
  /** Número que la persona escribió: la cuadrícula salta a su bloque. */
  focusNumber: number | null;
}

const BLOCK_SIZE = 100;

export function NumberGrid({ digitCount, maxBuyersPerNumber, occupancy, selected, onToggle, focusNumber }: Props) {
  const total = 10 ** digitCount;
  const blockCount = Math.max(1, Math.ceil(total / BLOCK_SIZE));
  const [block, setBlock] = useState(0);

  useEffect(() => {
    if (focusNumber !== null && focusNumber >= 0 && focusNumber < total) setBlock(Math.floor(focusNumber / BLOCK_SIZE));
  }, [focusNumber, total]);

  const pad = (n: number) => String(n).padStart(digitCount, "0");
  const start = block * BLOCK_SIZE;
  const end = Math.min(start + BLOCK_SIZE, total) - 1;
  const countOf = new Map(occupancy.map((o) => [o.number, o.count]));

  return (
    <div>
      {blockCount > 1 && (
        <div className="mb-3 flex items-center gap-2">
          <label htmlFor="number-block" className="text-sm text-text-secondary">{copy.public.blockLabel}</label>
          <select
            id="number-block"
            value={String(block)}
            onChange={(e) => setBlock(Number(e.target.value))}
            className="h-10 rounded-lg border border-white/[0.12] bg-surface px-3 font-mono text-sm text-text-primary"
          >
            {Array.from({ length: blockCount }, (_, i) => (
              <option key={i} value={i}>{pad(i * BLOCK_SIZE)}–{pad(Math.min((i + 1) * BLOCK_SIZE, total) - 1)}</option>
            ))}
          </select>
        </div>
      )}
      <div role="group" aria-label={copy.public.gridLabel(pad(start), pad(end))} className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
        {Array.from({ length: end - start + 1 }, (_, i) => {
          const n = start + i;
          const count = countOf.get(n) ?? 0;
          const exhausted = count >= maxBuyersPerNumber;
          const isSelected = selected.includes(n);
          const label = isSelected
            ? `${pad(n)}, seleccionado`
            : exhausted
              ? `${pad(n)}, agotado`
              : count > 0
                ? `${pad(n)}, ${count} de ${maxBuyersPerNumber} tomados`
                : pad(n);
          return (
            <button
              key={n}
              type="button"
              aria-label={label}
              aria-pressed={isSelected}
              disabled={exhausted && !isSelected}
              onClick={() => onToggle(n)}
              className={cn(
                "h-11 rounded-lg border font-mono text-[13px] font-semibold transition-colors",
                isSelected
                  ? "border-brand-primary bg-brand-primary/20 text-text-primary"
                  : exhausted
                    ? "cursor-not-allowed border-transparent bg-surface text-slate-600 line-through"
                    : count > 0
                      ? "border-warning/40 bg-surface-secondary text-warning"
                      : "border-white/[0.08] bg-surface-secondary text-text-primary hover:border-brand-primary/60",
              )}
            >
              {pad(n)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
