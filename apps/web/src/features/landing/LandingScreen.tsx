import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../../shared/components/ui/accordion";
import { Button } from "../../shared/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../../shared/components/ui/card";
import { copy } from "../../shared/copy";
import { PublicShell } from "../public/PublicShell";

interface ActiveCampaignSummary {
  id: string;
  name: string;
  currency: "USDT_BEP20" | "USDC_BEP20";
  eventCount: number;
}

interface RecentWinner {
  eventDrawWinnerId: string;
  campaignId: string;
  campaignName: string;
  eventId: string;
  eventName: string;
  prizeDescription: string;
  publicName: string;
  numbers: number[];
  createdAt: string;
  delivery: { destinationWallet: string; deliveryTxHash: string; deliveredAt: string } | null;
}

export function LandingScreen() {
  const campaignsQuery = useQuery({
    queryKey: ["public", "campaigns"],
    queryFn: () => apiFetch<ActiveCampaignSummary[]>("/public/campaigns"),
  });
  const recentWinnersQuery = useQuery({
    queryKey: ["public", "winners", "recent"],
    queryFn: () => apiFetch<RecentWinner[]>("/public/winners/recent"),
  });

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

      <section className="mb-16">
        <h2 className="mb-6 text-center text-2xl font-bold text-text-primary">{copy.landing.activeCampaignsTitle}</h2>
        {campaignsQuery.data?.length === 0 && <p className="text-center text-text-secondary">{copy.landing.noActiveCampaigns}</p>}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {campaignsQuery.data?.map((campaign) => (
            <Link key={campaign.id} to={`/participar/${campaign.id}`}>
              <Card>
                <CardHeader>
                  <CardTitle>{campaign.name}</CardTitle>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      </section>

      <section className="mb-16">
        <h2 className="mb-6 text-center text-2xl font-bold text-text-primary">{copy.landing.recentWinnersTitle}</h2>
        {recentWinnersQuery.data?.length === 0 && <p className="text-center text-text-secondary">{copy.landing.noRecentWinners}</p>}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {recentWinnersQuery.data?.map((winner) => (
            <Card key={winner.eventDrawWinnerId}>
              <CardHeader>
                <CardTitle>{winner.publicName}</CardTitle>
                <p className="text-sm text-text-secondary">{winner.campaignName} — {winner.eventName}</p>
              </CardHeader>
              <CardContent className="pt-0 text-sm text-text-secondary">
                <p>{winner.prizeDescription}</p>
                <p>{copy.landing.winnerNumbersLabel}: {winner.numbers.join(", ")}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="mb-16 text-center">
        <h2 className="mb-4 text-2xl font-bold text-text-primary">{copy.landing.auditTitle}</h2>
        <p className="mx-auto mb-6 max-w-xl text-text-secondary">{copy.landing.auditDescription}</p>
        <Button asChild variant="secondary">
          <Link to="/participar">{copy.landing.auditCta}</Link>
        </Button>
      </section>

      <section>
        <h2 className="mb-6 text-center text-2xl font-bold text-text-primary">{copy.landing.faqTitle}</h2>
        <Accordion type="single" collapsible className="mx-auto max-w-2xl">
          {copy.landing.faqItems.map((item) => (
            <AccordionItem key={item.question} value={item.question}>
              <AccordionTrigger>{item.question}</AccordionTrigger>
              <AccordionContent>{item.answer}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>
    </PublicShell>
  );
}
