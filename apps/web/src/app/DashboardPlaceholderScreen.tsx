import { AppShell } from "../shared/components/AppShell";
import { Card, CardContent } from "../shared/components/ui/card";
import { copy } from "../shared/copy";

export function DashboardPlaceholderScreen() {
  return (
    <AppShell>
      <Card>
        <CardContent className="pt-6 text-text-secondary">{copy.dashboard.welcome}</CardContent>
      </Card>
    </AppShell>
  );
}
