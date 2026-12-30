import { copy } from "../copy";
import { Button } from "../components/ui/button";
import { usePwaUpdate } from "./use-pwa-update";

export function UpdateNotice() {
  const { needRefresh, update, dismiss } = usePwaUpdate();
  if (!needRefresh) return null;
  return (
    <div role="status" className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-card border border-white/[0.08] bg-surface-secondary p-3 shadow-lg md:bottom-4">
      <span className="text-sm text-text-primary">{copy.pwa.updateAvailable}</span>
      <div className="flex shrink-0 gap-2">
        <Button size="sm" onClick={update}>{copy.pwa.updateButton}</Button>
        <Button size="sm" variant="secondary" onClick={dismiss}>{copy.pwa.later}</Button>
      </div>
    </div>
  );
}
