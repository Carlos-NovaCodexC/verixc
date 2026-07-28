export interface BackupCodesRevealProps {
  codes: string[];
  onAcknowledge: () => void;
}

export function BackupCodesReveal({ codes, onAcknowledge }: BackupCodesRevealProps) {
  return (
    <div>
      <h2 className="mb-2 text-lg font-bold text-text-primary">Guarda tus códigos de respaldo</h2>
      <p className="mb-4 text-sm text-text-secondary">
        Son la única forma de recuperar el acceso si pierdes tu dispositivo de autenticación. Cada uno se usa una
        sola vez. No se mostrarán de nuevo.
      </p>
      <ul className="mb-6 grid grid-cols-2 gap-2 font-mono text-sm text-text-primary">
        {codes.map((code) => (
          <li key={code} className="rounded bg-surface px-2 py-1">
            {code}
          </li>
        ))}
      </ul>
      <button
        onClick={onAcknowledge}
        className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
      >
        Ya guardé mis códigos, continuar
      </button>
    </div>
  );
}
