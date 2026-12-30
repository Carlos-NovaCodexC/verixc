import { copy } from "../../shared/copy";
import { PublicShell } from "./PublicShell";

export function RulesScreen() {
  return (
    <PublicShell>
      <main className="mx-auto max-w-2xl">
        <h1 className="mb-2 text-2xl font-extrabold text-text-primary">{copy.rules.title}</h1>
        <p className="mb-6 text-text-secondary">{copy.rules.intro}</p>
        <div className="flex flex-col gap-4">
          {copy.rules.sections.map((section, index) => (
            <section key={section.heading} className="rounded-card border border-white/[0.08] bg-surface-secondary p-5">
              <div className="mb-2 flex items-center gap-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-primary/15 font-mono text-sm font-semibold text-brand-primary">{index + 1}</span>
                <h2 className="text-lg font-semibold text-text-primary">{section.heading}</h2>
              </div>
              <p className="leading-relaxed text-text-secondary">{section.body}</p>
            </section>
          ))}
        </div>
      </main>
    </PublicShell>
  );
}
