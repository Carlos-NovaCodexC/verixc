import { copy } from "../../shared/copy";

const RESERVATION_SECONDS = 15 * 60;
const SIZE = 64;
const STROKE = 6;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** Anillo de cuenta regresiva de la reserva (15 min). */
export function ReservationRing({ remainingSeconds }: { remainingSeconds: number }) {
  const fraction = Math.min(1, Math.max(0, remainingSeconds / RESERVATION_SECONDS));
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  const urgent = remainingSeconds <= 120;
  return (
    <div role="timer" aria-label={copy.payments.reservationTimerLabel} className="flex items-center gap-3">
      <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} className="-rotate-90" aria-hidden="true">
        <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={STROKE} />
        <circle
          cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" stroke={urgent ? "#F59E0B" : "#60A5FA"} strokeWidth={STROKE} strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE} strokeDashoffset={CIRCUMFERENCE * (1 - fraction)}
          className="transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none"
        />
      </svg>
      <p className="font-mono text-lg font-semibold text-text-primary">{copy.orders.expiresInLabel(minutes, seconds)}</p>
    </div>
  );
}
