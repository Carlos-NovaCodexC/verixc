import { AppShell } from "../shared/components/AppShell";
import { copy } from "../shared/copy";

export function DashboardPlaceholderScreen() {
  return (
    <AppShell>
      <p className="text-text-secondary">
        {copy.dashboard.welcome}
      </p>
    </AppShell>
  );
}
