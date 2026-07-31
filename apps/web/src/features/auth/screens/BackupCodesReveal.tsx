import { copy } from "../../../shared/copy";
import { Button } from "../../../shared/components/ui/button";

export interface BackupCodesRevealProps {
  codes: string[];
  onAcknowledge: () => void;
}

export function BackupCodesReveal({ codes, onAcknowledge }: BackupCodesRevealProps) {
  return (
    <div>
      <h2 className="mb-2 text-lg font-bold text-text-primary">{copy.backupCodes.title}</h2>
      <p className="mb-4 text-sm text-text-secondary">
        {copy.backupCodes.description}
      </p>
      <ul className="mb-6 grid grid-cols-2 gap-2 font-mono text-sm text-text-primary">
        {codes.map((code) => (
          <li key={code} className="rounded bg-surface px-2 py-1">
            {code}
          </li>
        ))}
      </ul>
      <Button onClick={onAcknowledge} className="w-full">
        {copy.backupCodes.acknowledge}
      </Button>
    </div>
  );
}
