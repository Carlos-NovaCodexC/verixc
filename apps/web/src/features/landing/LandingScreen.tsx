import { Link } from "react-router-dom";
import { Button } from "../../shared/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../../shared/components/ui/card";
import { copy } from "../../shared/copy";
import { PublicShell } from "../public/PublicShell";

export function LandingScreen() {
  return (
    <PublicShell>
      <section className="mb-16 text-center">
        <h1 className="mb-4 bg-brand-gradient bg-clip-text text-4xl font-bold text-transparent">
          {copy.landing.heroTitle}
        </h1>
        <p className="mb-2 text-xl text-text-primary">{copy.landing.heroSubtitle}</p>
        <p className="mb-8 text-text-secondary">{copy.landing.heroTagline}</p>
        <Button asChild size="default">
          <Link to="/participar">{copy.landing.heroCta}</Link>
        </Button>
      </section>

      <section className="mb-16">
        <h2 className="mb-6 text-center text-2xl font-bold text-text-primary">{copy.landing.howItWorksTitle}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {copy.landing.howItWorksSteps.map((step, index) => (
            <Card key={step}>
              <CardHeader>
                <span className="text-sm font-bold text-brand-primary">{index + 1}</span>
                <CardTitle className="text-sm font-normal text-text-secondary">{step}</CardTitle>
              </CardHeader>
            </Card>
          ))}
        </div>
      </section>

      <section className="mb-16">
        <h2 className="mb-6 text-center text-2xl font-bold text-text-primary">{copy.landing.transparencyTitle}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {copy.landing.transparencyItems.map((item) => (
            <Card key={item}>
              <CardContent className="pt-6 text-center text-sm text-text-secondary">{item}</CardContent>
            </Card>
          ))}
        </div>
      </section>
    </PublicShell>
  );
}
