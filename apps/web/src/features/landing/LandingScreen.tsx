import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  BadgeCheck, Blocks, FileCheck2, FileSearch, Fingerprint, Hash, Landmark, ShieldCheck, Sparkles, Ticket, Trophy, Wallet,
} from "lucide-react";
import { apiFetch } from "../../shared/api/http-client";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../../shared/components/ui/accordion";
import { Button } from "../../shared/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../../shared/components/ui/card";
import { copy } from "../../shared/copy";
import { PublicShell } from "../public/PublicShell";

const HOW_IT_WORKS_ICONS = [Hash, Wallet, ShieldCheck, Ticket, Sparkles];
const TRANSPARENCY_ICONS = [Blocks, Landmark, FileSearch, FileCheck2, Fingerprint];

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
      <section className="relative mb-20 overflow-hidden px-4 py-8 text-center">
        <div
          className="pointer-events-none absolute -top-16 left-1/2 -z-10 h-72 w-72 -translate-x-1/2 rounded-full bg-brand-gradient opacity-20 blur-3xl sm:h-96 sm:w-96"
          aria-hidden="true"
        />
        <img src="/pwa-512x512.png" alt="" className="mx-auto mb-6 h-20 w-20 rounded-2xl sm:h-24 sm:w-24" />
        <h1 className="mb-4 bg-brand-gradient bg-clip-text text-4xl font-bold text-transparent">
          {copy.landing.heroTitle}
        </h1>
        <p className="mb-2 text-xl text-text-primary">{copy.landing.heroSubtitle}</p>
        <p className="mb-8 text-text-secondary">{copy.landing.heroTagline}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button asChild size="default">
            <Link to="/participar">{copy.landing.heroCta}</Link>
          </Button>
          <Button asChild size="default" variant="secondary">
            <Link to="/reglas">{copy.landing.howVerifyCta}</Link>
          </Button>
        </div>
      </section>

      <section className="mb-14">
        <h2 className="mb-6 text-center text-2xl font-bold text-text-primary">{copy.landing.howItWorksTitle}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {copy.landing.howItWorksSteps.map((step, index) => {
            const Icon = HOW_IT_WORKS_ICONS[index];
            return (
              <Card key={step} className="transition-transform hover:-translate-y-0.5">
                <CardHeader>
                  <div className="mb-2 flex items-center gap-2">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-primary/15 text-brand-primary">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <span className="text-sm font-bold text-brand-primary">{index + 1}</span>
                  </div>
                  <CardTitle className="text-sm font-normal text-text-secondary">{step}</CardTitle>
                </CardHeader>
              </Card>
            );
          })}
        </div>
      </section>

      <section className="mb-20">
        <h2 className="mb-6 text-center text-2xl font-bold text-text-primary">{copy.landing.transparencyTitle}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {copy.landing.transparencyItems.map((item, index) => {
            const Icon = TRANSPARENCY_ICONS[index];
            return (
              <Card key={item} className="transition-transform hover:-translate-y-0.5">
                <CardContent className="pt-6 text-center text-sm text-text-secondary">
                  <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-brand-primary/15 text-brand-primary">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  {item}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      <section className="mb-14">
        <h2 className="mb-6 text-center text-2xl font-bold text-text-primary">{copy.landing.activeCampaignsTitle}</h2>
        {campaignsQuery.data?.length === 0 && <p className="text-center text-text-secondary">{copy.landing.noActiveCampaigns}</p>}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {campaignsQuery.data?.map((campaign) => (
            <Link key={campaign.id} to={`/participar/${campaign.id}`}>
              <Card className="h-full overflow-hidden transition-transform hover:-translate-y-0.5">
                <div className="flex h-28 items-center justify-center bg-brand-gradient">
                  <Ticket className="h-10 w-10 text-white/90" aria-hidden="true" />
                </div>
                <CardHeader>
                  <CardTitle>{campaign.name}</CardTitle>
                  <p className="text-xs text-text-secondary">{copy.landing.eventCountLabel(campaign.eventCount)}</p>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      </section>

      <section className="mb-20">
        <h2 className="mb-6 text-center text-2xl font-bold text-text-primary">{copy.landing.recentWinnersTitle}</h2>
        {recentWinnersQuery.data?.length === 0 && <p className="text-center text-text-secondary">{copy.landing.noRecentWinners}</p>}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {recentWinnersQuery.data?.map((winner) => (
            <Card key={winner.eventDrawWinnerId} className="transition-transform hover:-translate-y-0.5">
              <CardHeader className="flex-row items-center gap-3 space-y-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-premium/15 text-brand-premium">
                  <Trophy className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <CardTitle>{winner.publicName}</CardTitle>
                  <p className="text-xs text-text-secondary">{winner.campaignName} — {winner.eventName}</p>
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                <p className="text-2xl font-bold text-text-primary">{winner.prizeDescription}</p>
                <p className="mt-1 text-sm text-text-secondary">{copy.landing.winnerNumbersLabel}: {winner.numbers.join(", ")}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="mb-16 text-center">
        <Card className="mx-auto max-w-2xl">
          <CardContent className="pt-6">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-brand-primary/15 text-brand-primary">
              <BadgeCheck className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="mb-4 text-2xl font-bold text-text-primary">{copy.landing.auditTitle}</h2>
            <p className="mx-auto mb-6 max-w-xl text-text-secondary">{copy.landing.auditDescription}</p>
            <Button asChild variant="secondary">
              <Link to="/participar">{copy.landing.auditCta}</Link>
            </Button>
          </CardContent>
        </Card>
      </section>

      <section className="mx-auto mb-14 max-w-2xl rounded-card border border-white/[0.08] bg-surface-secondary p-5">
        <p className="font-semibold text-text-primary">{copy.landing.lostLinkTitle}</p>
        <Link to="/consultar" className="font-semibold text-brand-primary">{copy.landing.lostLinkCta}</Link>
      </section>

      <section>
        <h2 className="mb-6 text-center text-2xl font-bold text-text-primary">{copy.landing.faqTitle}</h2>
        <Card className="mx-auto max-w-2xl">
          <CardContent className="pt-6">
            <Accordion type="single" collapsible>
              {copy.landing.faqItems.map((item) => (
                <AccordionItem key={item.question} value={item.question}>
                  <AccordionTrigger>{item.question}</AccordionTrigger>
                  <AccordionContent>{item.answer}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </CardContent>
        </Card>
      </section>
    </PublicShell>
  );
}
