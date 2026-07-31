# Módulo 8 — Landing Page + Rediseño Visual Integral — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir la landing page de VERIXC (`VERIXC.docx` §24) y rediseñar visualmente las pantallas públicas de prioridad alta y el panel de administración de prioridad media, introduciendo shadcn/ui real como sistema de componentes, sin tocar ninguna lógica de negocio existente.

**Architecture:** Fundación de design system (shadcn/ui remapeado a los tokens de la Guía V1.0) construida primero; luego, en orden, el endpoint de backend nuevo, la landing, las pantallas públicas, y el panel de administración — cada capa reutilizando los primitivos ya construidos y añadiendo solo los que necesita por primera vez.

**Tech Stack:** React 18 + Vite + TypeScript + Tailwind CSS 3 (frontend, sin cambios) + shadcn/ui (nuevo, sobre Radix UI) + NestJS + Prisma (backend, solo para el endpoint nuevo del §4).

## Global Constraints

- **Spec de referencia:** `docs/superpowers/specs/2026-07-31-modulo-8-landing-rediseno-visual-design.md` (commits `af92900`, `7b137b9`).
- **Regla no negociable (spec §2, copiada verbatim):** cero cambios de lógica de negocio, cero cambios de datos, cero cambios de comportamiento funcional. Cada tarea toca exclusivamente JSX de presentación, clases de Tailwind, composición, espaciado, tipografía, jerarquía visual, micro-interacciones puramente visuales. Ningún cambio en use cases, controllers, hooks de datos/queries (más allá de envolver su output en JSX distinto), lógica de validación, ni estructura de props/estado que afecte comportamiento observable.
- **Únicas 2 excepciones aprobadas** a la regla anterior (spec §2.1): Tarea 6 (`RootScreen`, enrutamiento condicional por sesión) y Tareas 4-5 (módulo de backend nuevo `public-winners`, solo lectura). Ninguna otra tarea puede tocar código no-visual; si surge esa necesidad, la tarea se detiene y se escala al usuario.
- **Verificación de tres capas obligatoria en CADA tarea** (spec §9): (1) `git diff` del archivo tocado solo debe mostrar JSX/clases Tailwind/imports de `../../shared/components/ui/*` — nunca imports de hooks de datos, lógica de handlers, `useState` nuevo con propósito no-visual, ni props nuevas a componentes de datos; (2) suite automatizada verde, sin cambiar la intención de ningún test (solo selectores si el elemento HTML cambió de contenedor); (3) verificación visual manual en navegador, obligatoria al cerrar cada bloque (Landing: Tarea 9; Pantallas públicas: Tarea 15; Admin: Tarea 27).
- **Colores/tipografía**: exclusivamente los tokens ya definidos en `apps/web/tailwind.config.ts` (`surface`, `surface-secondary`, `brand-primary`, `brand-secondary`, `brand-premium`, `text-primary`, `text-secondary`, `success`, `warning`, `danger`, `brand-gradient`, `rounded-card` = 16px). Ningún componente shadcn nuevo introduce colores fuera de ese set.
- **Sin alias de rutas `@/`**: todos los imports nuevos son relativos, igual que el resto del proyecto.
- **`components.json` con `"cssVariables": false`**: nunca se introduce el set `--background`/`--foreground` por defecto de shadcn.
- **Sin la librería `tailwindcss-animate`**: las transiciones de Accordion/Select se logran con clases Tailwind estándar (`transition-all`, `data-[state=open]:...` de Radix), no con un plugin nuevo — consistente con "evitar animaciones innecesarias" de la Guía V1.0.
- **Entorno no interactivo (CLAUDE.md §2.2, mismo tipo de restricción)**: el CLI interactivo de shadcn (`npx shadcn init` / `npx shadcn add`) requiere prompts que no funcionan en este entorno. Cada tarea de componente shadcn escribe `components.json` y los archivos de componente **a mano**, siguiendo el código exacto de este plan — no se ejecuta el CLI de shadcn en ningún paso.

---

## FASE 1 — Fundación del design system

### Task 1: Instalación de shadcn/ui + primitivo `Button`

**Files:**
- Create: `apps/web/components.json`
- Create: `apps/web/src/shared/lib/utils.ts`
- Create: `apps/web/src/shared/lib/utils.test.ts`
- Create: `apps/web/src/shared/components/ui/button.tsx`
- Create: `apps/web/src/shared/components/ui/button.test.tsx`
- Modify: `apps/web/package.json` (dependencias nuevas)

**Interfaces:**
- Produce: `cn(...inputs: ClassValue[]): string` (helper de merge de clases, usado por todos los componentes shadcn futuros). `Button` — componente con `variant: "primary" | "secondary"`, `size: "default" | "sm"`, `asChild?: boolean`.

- [ ] **Step 1: Instalar dependencias**

```bash
cd apps/web
npm install class-variance-authority clsx tailwind-merge @radix-ui/react-slot
```

- [ ] **Step 2: Crear `components.json`**

```json
{
  "$schema": "https://ui.shadcn.com/schema.json",
  "style": "default",
  "rsc": false,
  "tsx": true,
  "tailwind": {
    "config": "tailwind.config.ts",
    "css": "src/index.css",
    "baseColor": "slate",
    "cssVariables": false,
    "prefix": ""
  },
  "aliases": {
    "components": "src/shared/components/ui",
    "utils": "src/shared/lib/utils"
  }
}
```

- [ ] **Step 3: Escribir el test que falla — `cn()`**

`apps/web/src/shared/lib/utils.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn", () => {
  it("combina clases y resuelve conflictos de Tailwind a favor de la última", () => {
    expect(cn("px-2 py-1", "px-4")).toBe("py-1 px-4");
  });

  it("ignora valores falsy", () => {
    expect(cn("text-white", false && "hidden", undefined, "font-bold")).toBe("text-white font-bold");
  });
});
```

- [ ] **Step 4: Confirmar que falla**

Run: `cd apps/web && npx vitest run src/shared/lib/utils.test.ts`
Expected: FAIL — `Cannot find module './utils'`.

- [ ] **Step 5: Implementar `cn()`**

`apps/web/src/shared/lib/utils.ts`:
```ts
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
```

- [ ] **Step 6: Confirmar que pasa**

Run: `npx vitest run src/shared/lib/utils.test.ts`
Expected: PASS.

- [ ] **Step 7: Escribir el test que falla — `Button`**

`apps/web/src/shared/components/ui/button.test.tsx`:
```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./button";

describe("Button", () => {
  it("renderiza un <button> con la variante primary por defecto", () => {
    render(<Button>Continuar</Button>);
    const button = screen.getByRole("button", { name: "Continuar" });
    expect(button).toHaveClass("bg-brand-gradient");
  });

  it("aplica la variante secondary cuando se indica", () => {
    render(<Button variant="secondary">Cancelar</Button>);
    expect(screen.getByRole("button", { name: "Cancelar" })).toHaveClass("border-brand-primary");
  });

  it("dispara onClick al hacer click", async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Enviar</Button>);
    screen.getByRole("button", { name: "Enviar" }).click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("con asChild, renderiza el elemento hijo real (ej. un <a>) en vez de un <button>", () => {
    render(
      <Button asChild>
        <a href="/participar">Ver campañas</a>
      </Button>,
    );
    const link = screen.getByRole("link", { name: "Ver campañas" });
    expect(link).toHaveAttribute("href", "/participar");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("respeta disabled", () => {
    render(<Button disabled>Enviar</Button>);
    expect(screen.getByRole("button", { name: "Enviar" })).toBeDisabled();
  });
});
```

- [ ] **Step 8: Confirmar que falla**

Run: `npx vitest run src/shared/components/ui/button.test.tsx`
Expected: FAIL — `Cannot find module './button'`.

- [ ] **Step 9: Implementar `Button`**

`apps/web/src/shared/components/ui/button.tsx`:
```tsx
import { ButtonHTMLAttributes, forwardRef } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center rounded-md text-sm font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-brand-gradient text-white hover:brightness-110",
        secondary: "border border-brand-primary bg-surface-secondary text-text-primary hover:bg-surface",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-8 px-3 text-xs",
      },
    },
    defaultVariants: { variant: "primary", size: "default" },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  },
);
Button.displayName = "Button";
```

- [ ] **Step 10: Confirmar que pasa**

Run: `npx vitest run src/shared/components/ui/button.test.tsx`
Expected: PASS (5 tests).

- [ ] **Step 11: Commit**

```bash
git add apps/web/package.json apps/web/package-lock.json apps/web/components.json apps/web/src/shared/lib apps/web/src/shared/components/ui/button.tsx apps/web/src/shared/components/ui/button.test.tsx
git commit -m "feat: install shadcn/ui foundation (cn helper + Button primitive)"
```

---

### Task 2: Primitivo `Card`

**Files:**
- Create: `apps/web/src/shared/components/ui/card.tsx`
- Create: `apps/web/src/shared/components/ui/card.test.tsx`

**Interfaces:**
- Consumes: `cn` (Tarea 1).
- Produce: `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`.

- [ ] **Step 1: Escribir el test que falla**

`apps/web/src/shared/components/ui/card.test.tsx`:
```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./card";

describe("Card", () => {
  it("renderiza título, descripción y contenido con los tokens de la Guía V1.0", () => {
    render(
      <Card data-testid="card">
        <CardHeader>
          <CardTitle>Campaña X</CardTitle>
          <CardDescription>100 USDT</CardDescription>
        </CardHeader>
        <CardContent>Detalle</CardContent>
      </Card>,
    );
    const card = screen.getByTestId("card");
    expect(card).toHaveClass("bg-surface-secondary");
    expect(card).toHaveClass("rounded-card");
    expect(screen.getByText("Campaña X")).toBeInTheDocument();
    expect(screen.getByText("100 USDT")).toBeInTheDocument();
    expect(screen.getByText("Detalle")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `npx vitest run src/shared/components/ui/card.test.tsx`
Expected: FAIL — `Cannot find module './card'`.

- [ ] **Step 3: Implementar `Card`**

`apps/web/src/shared/components/ui/card.tsx`:
```tsx
import { HTMLAttributes, forwardRef } from "react";
import { cn } from "../../lib/utils";

export const Card = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn("rounded-card border border-white/[0.08] bg-surface-secondary shadow-sm", className)}
      {...props}
    />
  ),
);
Card.displayName = "Card";

export const CardHeader = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => <div ref={ref} className={cn("flex flex-col space-y-1.5 p-6", className)} {...props} />,
);
CardHeader.displayName = "CardHeader";

export const CardTitle = forwardRef<HTMLHeadingElement, HTMLAttributes<HTMLHeadingElement>>(
  ({ className, ...props }, ref) => <h3 ref={ref} className={cn("text-lg font-semibold text-text-primary", className)} {...props} />,
);
CardTitle.displayName = "CardTitle";

export const CardDescription = forwardRef<HTMLParagraphElement, HTMLAttributes<HTMLParagraphElement>>(
  ({ className, ...props }, ref) => <p ref={ref} className={cn("text-sm text-text-secondary", className)} {...props} />,
);
CardDescription.displayName = "CardDescription";

export const CardContent = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => <div ref={ref} className={cn("p-6 pt-0", className)} {...props} />,
);
CardContent.displayName = "CardContent";

export const CardFooter = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => <div ref={ref} className={cn("flex items-center p-6 pt-0", className)} {...props} />,
);
CardFooter.displayName = "CardFooter";
```

- [ ] **Step 4: Confirmar que pasa**

Run: `npx vitest run src/shared/components/ui/card.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/shared/components/ui/card.tsx apps/web/src/shared/components/ui/card.test.tsx
git commit -m "feat: add Card primitive to design system foundation"
```

---

### Task 3: Primitivo `Badge` + verificación de la fundación

**Files:**
- Create: `apps/web/src/shared/components/ui/badge.tsx`
- Create: `apps/web/src/shared/components/ui/badge.test.tsx`

**Interfaces:**
- Consumes: `cn` (Tarea 1).
- Produce: `Badge` con `variant: "success" | "warning" | "danger" | "neutral"`.

- [ ] **Step 1: Escribir el test que falla**

`apps/web/src/shared/components/ui/badge.test.tsx`:
```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Badge } from "./badge";

describe("Badge", () => {
  it("variante neutral por defecto", () => {
    render(<Badge>Activa</Badge>);
    expect(screen.getByText("Activa")).toHaveClass("text-text-secondary");
  });

  it("variante success usa el color de éxito de la Guía V1.0", () => {
    render(<Badge variant="success">Aprobada</Badge>);
    expect(screen.getByText("Aprobada")).toHaveClass("text-success");
  });

  it("variante danger usa el color de error de la Guía V1.0", () => {
    render(<Badge variant="danger">Rechazada</Badge>);
    expect(screen.getByText("Rechazada")).toHaveClass("text-danger");
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `npx vitest run src/shared/components/ui/badge.test.tsx`
Expected: FAIL — `Cannot find module './badge'`.

- [ ] **Step 3: Implementar `Badge`**

`apps/web/src/shared/components/ui/badge.tsx`:
```tsx
import { HTMLAttributes } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const badgeVariants = cva("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold", {
  variants: {
    variant: {
      success: "bg-success/15 text-success",
      warning: "bg-warning/15 text-warning",
      danger: "bg-danger/15 text-danger",
      neutral: "bg-white/10 text-text-secondary",
    },
  },
  defaultVariants: { variant: "neutral" },
});

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant, className }))} {...props} />;
}
```

- [ ] **Step 4: Confirmar que pasa**

Run: `npx vitest run src/shared/components/ui/badge.test.tsx`
Expected: PASS.

- [ ] **Step 5: Regresión completa de la fundación**

Run: `npx vitest run`
Expected: PASS — todos los tests previos (138 antes de este módulo) más los nuevos de `utils`/`Button`/`Card`/`Badge`. Si algo se rompe aquí, es un problema de la fundación, no de una pantalla — no continuar a la Fase 2 hasta que esté verde.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/shared/components/ui/badge.tsx apps/web/src/shared/components/ui/badge.test.tsx
git commit -m "feat: add Badge primitive, complete design system foundation"
```

---

## FASE 2 — Backend: `GET /public/winners/recent` (excepción aprobada §2.1.2)

### Task 4: Domain + Infrastructure — `RecentWinnersRepository`

**Files:**
- Create: `apps/api/src/modules/public-winners/domain/recent-winner.ts`
- Create: `apps/api/src/modules/public-winners/domain/recent-winners.repository.ts`
- Create: `apps/api/src/modules/public-winners/infrastructure/prisma-recent-winners.repository.ts`
- Test: `apps/api/src/modules/public-winners/infrastructure/prisma-recent-winners.repository.integration-spec.ts`

**Interfaces:**
- Produce: `RecentWinner` interface; `RECENT_WINNERS_REPOSITORY` symbol; `RecentWinnersRepository { listRecent(limit: number): Promise<RecentWinner[]> }`; `PrismaRecentWinnersRepository` implementación.

- [ ] **Step 1: Definir el dominio**

`apps/api/src/modules/public-winners/domain/recent-winner.ts`:
```ts
export interface RecentWinner {
  eventDrawWinnerId: string;
  campaignId: string;
  campaignName: string;
  eventId: string;
  eventName: string;
  prizeDescription: string;
  publicName: string;
  numbers: number[];
  createdAt: Date;
  delivery: { destinationWallet: string; deliveryTxHash: string; deliveredAt: Date } | null;
}
```

`apps/api/src/modules/public-winners/domain/recent-winners.repository.ts`:
```ts
import { RecentWinner } from "./recent-winner";

export const RECENT_WINNERS_REPOSITORY = Symbol("RecentWinnersRepository");

export interface RecentWinnersRepository {
  listRecent(limit: number): Promise<RecentWinner[]>;
}
```

- [ ] **Step 2: Escribir la prueba de integración que falla**

`apps/api/src/modules/public-winners/infrastructure/prisma-recent-winners.repository.integration-spec.ts`:
```ts
import { PrismaClient } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaRecentWinnersRepository } from "./prisma-recent-winners.repository";

const prisma = new PrismaClient();
const repository = new PrismaRecentWinnersRepository(prisma as unknown as PrismaService);
const createdCampaignIds: string[] = [];

async function seedWinner(offsetMs: number, withDelivery: boolean) {
  const campaign = await prisma.campaign.create({
    data: { name: `Campaña recent-winners ${Date.now()}-${offsetMs}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
  });
  createdCampaignIds.push(campaign.id);
  const event = await prisma.event.create({
    data: {
      campaignId: campaign.id, name: "Evento recent-winners", prizeDescription: "50 USDT",
      eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN", digitCount: 2,
      maxBuyersPerNumber: 1, numberPrice: 1, status: "FINALIZADA",
    },
  });
  const order = await prisma.order.create({
    data: {
      eventId: event.id, publicName: "Ganador Reciente", whatsapp: "+50688880001", quantity: 1, unitPrice: 1, totalValue: 1,
      currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 60_000),
      numbers: { create: [{ eventId: event.id, number: 5 }] },
    },
  });
  const draw = await prisma.eventDraw.create({
    data: { eventId: event.id, method: "BLOCKCHAIN", status: "COMPLETADO", winningNumber: "05" },
  });
  const winner = await prisma.eventDrawWinner.create({
    data: { eventDrawId: draw.id, orderId: order.id, createdAt: new Date(Date.now() - offsetMs) },
  });
  if (withDelivery) {
    await prisma.prizeDelivery.create({
      data: {
        eventDrawWinnerId: winner.id, destinationWallet: "0x1111111111111111111111111111111111111111",
        deliveryTxHash: `0xdelivery${offsetMs}`, deliveredAt: new Date(), registeredByUserId: "seed-user",
      },
    });
  }
  return { campaignId: campaign.id, eventId: event.id, winnerId: winner.id };
}

afterAll(async () => {
  const events = await prisma.event.findMany({ where: { campaignId: { in: createdCampaignIds } }, select: { id: true } });
  const eventIds = events.map((e) => e.id);
  const draws = await prisma.eventDraw.findMany({ where: { eventId: { in: eventIds } }, select: { id: true } });
  await prisma.eventDrawWinner.deleteMany({ where: { eventDrawId: { in: draws.map((d) => d.id) } } }).catch(() => undefined);
  await prisma.order.deleteMany({ where: { eventId: { in: eventIds } } }).catch(() => undefined);
  await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
  await prisma.$disconnect();
});

describe("PrismaRecentWinnersRepository", () => {
  it("devuelve los ganadores ordenados del más reciente al más antiguo, respetando el límite", async () => {
    const older = await seedWinner(120_000, false);
    const newer = await seedWinner(1_000, true);

    const result = await repository.listRecent(1);

    expect(result).toHaveLength(1);
    expect(result[0].eventDrawWinnerId).toBe(newer.winnerId);
    expect(result[0].publicName).toBe("Ganador Reciente");
    expect(result[0].numbers).toEqual([5]);
    expect(result[0].delivery).toEqual(
      expect.objectContaining({ destinationWallet: "0x1111111111111111111111111111111111111111" }),
    );
    void older;
  });

  it("nunca expone whatsapp/telegram/email del ganador", async () => {
    await seedWinner(500, false);
    const result = await repository.listRecent(5);
    expect(JSON.stringify(result)).not.toContain("+50688880001");
  });
});
```

- [ ] **Step 3: Confirmar que falla**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest prisma-recent-winners.repository.integration-spec --runInBand`
Expected: FAIL — `Cannot find module './prisma-recent-winners.repository'`.

- [ ] **Step 4: Implementar el repositorio**

`apps/api/src/modules/public-winners/infrastructure/prisma-recent-winners.repository.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { RecentWinner } from "../domain/recent-winner";
import { RecentWinnersRepository } from "../domain/recent-winners.repository";

@Injectable()
export class PrismaRecentWinnersRepository implements RecentWinnersRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async listRecent(limit: number): Promise<RecentWinner[]> {
    const winners = await this.prisma.eventDrawWinner.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        createdAt: true,
        order: { select: { publicName: true, numbers: { select: { number: true } } } },
        eventDraw: {
          select: {
            event: {
              select: { id: true, name: true, prizeDescription: true, campaignId: true, campaign: { select: { name: true } } },
            },
          },
        },
        prizeDelivery: { select: { destinationWallet: true, deliveryTxHash: true, deliveredAt: true } },
      },
    });

    return winners.map((w) => ({
      eventDrawWinnerId: w.id,
      campaignId: w.eventDraw.event.campaignId,
      campaignName: w.eventDraw.event.campaign.name,
      eventId: w.eventDraw.event.id,
      eventName: w.eventDraw.event.name,
      prizeDescription: w.eventDraw.event.prizeDescription,
      publicName: w.order.publicName,
      numbers: w.order.numbers.map((n) => n.number),
      createdAt: w.createdAt,
      delivery: w.prizeDelivery
        ? { destinationWallet: w.prizeDelivery.destinationWallet, deliveryTxHash: w.prizeDelivery.deliveryTxHash, deliveredAt: w.prizeDelivery.deliveredAt }
        : null,
    }));
  }
}
```

- [ ] **Step 5: Confirmar que pasa**

Run: `set -a && source ../../.env && set +a && npx jest prisma-recent-winners.repository.integration-spec --runInBand`
Expected: PASS (2 tests).

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/modules/public-winners/domain apps/api/src/modules/public-winners/infrastructure
git commit -m "feat: add RecentWinnersRepository (public-winners module, read-only)"
```

---

### Task 5: Application + Presentation — `GET /public/winners/recent`

**Files:**
- Create: `apps/api/src/modules/public-winners/application/list-recent-winners.use-case.ts`
- Test: `apps/api/src/modules/public-winners/application/list-recent-winners.use-case.spec.ts`
- Create: `apps/api/src/modules/public-winners/presentation/public-winners.controller.ts`
- Create: `apps/api/src/modules/public-winners/public-winners.module.ts`
- Test: `apps/api/src/modules/public-winners/presentation/public-winners.controller.e2e-spec.ts`
- Modify: `apps/api/src/app.module.ts`

**Interfaces:**
- Consumes: `RecentWinnersRepository`, `RECENT_WINNERS_REPOSITORY` (Tarea 4).
- Produce: `ListRecentWinnersUseCase.execute(): Promise<RecentWinnerResponse[]>`; `GET /public/winners/recent`.

- [ ] **Step 1: Escribir el test unitario que falla**

`apps/api/src/modules/public-winners/application/list-recent-winners.use-case.spec.ts`:
```ts
import { RecentWinnersRepository } from "../domain/recent-winners.repository";
import { ListRecentWinnersUseCase } from "./list-recent-winners.use-case";

describe("ListRecentWinnersUseCase", () => {
  it("pide al repositorio como máximo 10 ganadores y mapea las fechas a ISO", async () => {
    const repository = {
      listRecent: jest.fn().mockResolvedValue([
        {
          eventDrawWinnerId: "w1", campaignId: "c1", campaignName: "Campaña X", eventId: "e1", eventName: "Evento X",
          prizeDescription: "100 USDT", publicName: "Ana Pérez", numbers: [7], createdAt: new Date("2026-11-01T00:00:00.000Z"),
          delivery: { destinationWallet: "0xabc", deliveryTxHash: "0xdef", deliveredAt: new Date("2026-11-02T00:00:00.000Z") },
        },
      ]),
    } as unknown as jest.Mocked<RecentWinnersRepository>;
    const useCase = new ListRecentWinnersUseCase(repository);

    const result = await useCase.execute();

    expect(repository.listRecent).toHaveBeenCalledWith(10);
    expect(result).toEqual([
      {
        eventDrawWinnerId: "w1", campaignId: "c1", campaignName: "Campaña X", eventId: "e1", eventName: "Evento X",
        prizeDescription: "100 USDT", publicName: "Ana Pérez", numbers: [7], createdAt: "2026-11-01T00:00:00.000Z",
        delivery: { destinationWallet: "0xabc", deliveryTxHash: "0xdef", deliveredAt: "2026-11-02T00:00:00.000Z" },
      },
    ]);
  });

  it("mapea delivery null cuando el premio aún no se entregó", async () => {
    const repository = {
      listRecent: jest.fn().mockResolvedValue([
        {
          eventDrawWinnerId: "w2", campaignId: "c1", campaignName: "Campaña X", eventId: "e1", eventName: "Evento X",
          prizeDescription: "100 USDT", publicName: "Beto Gómez", numbers: [3], createdAt: new Date("2026-11-01T00:00:00.000Z"),
          delivery: null,
        },
      ]),
    } as unknown as jest.Mocked<RecentWinnersRepository>;
    const useCase = new ListRecentWinnersUseCase(repository);

    const result = await useCase.execute();

    expect(result[0].delivery).toBeNull();
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest list-recent-winners.use-case.spec --runInBand`
Expected: FAIL — `Cannot find module './list-recent-winners.use-case'`.

- [ ] **Step 3: Implementar el use case**

`apps/api/src/modules/public-winners/application/list-recent-winners.use-case.ts`:
```ts
import { Inject, Injectable } from "@nestjs/common";
import { RECENT_WINNERS_REPOSITORY, RecentWinnersRepository } from "../domain/recent-winners.repository";

const RECENT_WINNERS_LIMIT = 10;

export interface RecentWinnerResponse {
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

@Injectable()
export class ListRecentWinnersUseCase {
  constructor(@Inject(RECENT_WINNERS_REPOSITORY) private readonly recentWinnersRepository: RecentWinnersRepository) {}

  async execute(): Promise<RecentWinnerResponse[]> {
    const winners = await this.recentWinnersRepository.listRecent(RECENT_WINNERS_LIMIT);
    return winners.map((w) => ({
      eventDrawWinnerId: w.eventDrawWinnerId, campaignId: w.campaignId, campaignName: w.campaignName,
      eventId: w.eventId, eventName: w.eventName, prizeDescription: w.prizeDescription,
      publicName: w.publicName, numbers: w.numbers, createdAt: w.createdAt.toISOString(),
      delivery: w.delivery
        ? { destinationWallet: w.delivery.destinationWallet, deliveryTxHash: w.delivery.deliveryTxHash, deliveredAt: w.delivery.deliveredAt.toISOString() }
        : null,
    }));
  }
}
```

- [ ] **Step 4: Confirmar que pasa**

Run: `npx jest list-recent-winners.use-case.spec --runInBand`
Expected: PASS (2 tests).

- [ ] **Step 5: Controller + módulo**

`apps/api/src/modules/public-winners/presentation/public-winners.controller.ts`:
```ts
import { Controller, Get } from "@nestjs/common";
import { ListRecentWinnersUseCase } from "../application/list-recent-winners.use-case";

@Controller("public/winners")
export class PublicWinnersController {
  constructor(private readonly listRecentWinners: ListRecentWinnersUseCase) {}

  @Get("recent")
  getRecent() {
    return this.listRecentWinners.execute();
  }
}
```

`apps/api/src/modules/public-winners/public-winners.module.ts`:
```ts
import { Module } from "@nestjs/common";
import { RECENT_WINNERS_REPOSITORY } from "./domain/recent-winners.repository";
import { PrismaRecentWinnersRepository } from "./infrastructure/prisma-recent-winners.repository";
import { ListRecentWinnersUseCase } from "./application/list-recent-winners.use-case";
import { PublicWinnersController } from "./presentation/public-winners.controller";

@Module({
  imports: [],
  controllers: [PublicWinnersController],
  providers: [
    { provide: RECENT_WINNERS_REPOSITORY, useClass: PrismaRecentWinnersRepository },
    ListRecentWinnersUseCase,
  ],
})
export class PublicWinnersModule {}
```

Nota: sin `@Throttle` explícito — usa el default global de la app (5 req/60s), igual que `GET /public/audit/events/:eventId` (Módulo 7), mismo criterio para endpoints públicos de solo lectura.

- [ ] **Step 6: Registrar el módulo en `app.module.ts`**

Leer `apps/api/src/app.module.ts` primero para confirmar el patrón exacto de import/registro (ya usado para `PublicAuditModule`), y agregar `PublicWinnersModule` de la misma forma:
```ts
import { PublicWinnersModule } from "./modules/public-winners/public-winners.module";
// ... dentro del arreglo imports, junto a PublicAuditModule:
PublicWinnersModule,
```

- [ ] **Step 7: Escribir el e2e que falla**

`apps/api/src/modules/public-winners/presentation/public-winners.controller.e2e-spec.ts`:
```ts
import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("PublicWinnersController — GET /public/winners/recent (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    const events = await prisma.event.findMany({ where: { campaignId: { in: createdCampaignIds } }, select: { id: true } });
    const eventIds = events.map((e) => e.id);
    const draws = await prisma.eventDraw.findMany({ where: { eventId: { in: eventIds } }, select: { id: true } });
    await prisma.eventDrawWinner.deleteMany({ where: { eventDrawId: { in: draws.map((d) => d.id) } } }).catch(() => undefined);
    await prisma.order.deleteMany({ where: { eventId: { in: eventIds } } }).catch(() => undefined);
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
    await app.close();
  });

  it("flujo real: devuelve el ganador recién sembrado, sin exponer whatsapp", async () => {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña winners e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento winners e2e", prizeDescription: "200 USDT",
        eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN", digitCount: 2,
        maxBuyersPerNumber: 1, numberPrice: 1, status: "FINALIZADA",
      },
    });
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Winner E2E", whatsapp: "+50688889999", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 60_000),
        numbers: { create: [{ eventId: event.id, number: 9 }] },
      },
    });
    const draw = await prisma.eventDraw.create({ data: { eventId: event.id, method: "BLOCKCHAIN", status: "COMPLETADO", winningNumber: "09" } });
    await prisma.eventDrawWinner.create({ data: { eventDrawId: draw.id, orderId: order.id } });

    const res = await request(app.getHttpServer()).get("/public/winners/recent");

    expect(res.status).toBe(200);
    const found = res.body.find((w: { eventId: string }) => w.eventId === event.id);
    expect(found).toBeDefined();
    expect(found.publicName).toBe("Winner E2E");
    expect(found.numbers).toEqual([9]);
    expect(found.delivery).toBeNull();
    expect(JSON.stringify(res.body)).not.toContain("+50688889999");
  });
});
```

- [ ] **Step 8: Confirmar que falla**

Run: `set -a && source ../../.env && set +a && npx jest --config ./test/jest-e2e.json public-winners.controller.e2e-spec --runInBand`
Expected: FAIL — 404 (ruta no registrada) hasta completar el Step 6.

- [ ] **Step 9: Confirmar que pasa**

Run: `set -a && source ../../.env && set +a && npx jest --config ./test/jest-e2e.json public-winners.controller.e2e-spec --runInBand`
Expected: PASS.

- [ ] **Step 10: Regresión completa de backend**

Run:
```bash
npx jest --runInBand
npx jest --config ./test/jest-e2e.json --runInBand
```
Expected: PASS en ambos (todos los tests previos + los nuevos de `public-winners`).

- [ ] **Step 11: Commit**

```bash
git add apps/api/src/modules/public-winners apps/api/src/app.module.ts
git commit -m "feat: add GET /public/winners/recent endpoint (public-winners module)"
```

---

## FASE 3 — Landing page + `RootScreen` (excepción aprobada §2.1.1)

### Task 6: `RootScreen` + mover el dashboard admin a `/admin`

**Files:**
- Create: `apps/web/src/app/RootScreen.tsx`
- Create: `apps/web/src/app/RootScreen.test.tsx`
- Modify: `apps/web/src/app/AppRouter.tsx`
- Modify: `apps/web/src/shared/components/AppShell.tsx:18` (target del `<Link to="/">`)

**Interfaces:**
- Consumes: `useAuth()` (ya existente, sin modificar) — `status: AuthStatus`.
- Produce: `RootScreen` (componente, sin props).

**Nota — única excepción de enrutamiento de este plan (spec §2.1.1)**: `RootScreen` lee `useAuth().status` para decidir entre landing pública y redirect a `/admin`. No modifica `Gate.tsx` ni `resolve-redirect.ts`. El fallback existente de `resolve-redirect.ts` (`status === "AUTHENTICATED" && !isGatePath → null`, y `isGatePath → "/"`) sigue intacto: un usuario autenticado que visite `/login` sigue siendo enviado a `"/"` sin cambios — y en `"/"` es ahora `RootScreen` quien lo redirige a `/admin`. Confirma esto releyendo `apps/web/src/app/resolve-redirect.ts` antes de tocar nada, para verificar que sigue siendo así.

- [ ] **Step 1: Escribir el test que falla**

`apps/web/src/app/RootScreen.test.tsx`:
```tsx
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

const mockUseAuth = vi.fn();
vi.mock("../features/auth/hooks/AuthContext", () => ({ useAuth: () => mockUseAuth() }));

import { RootScreen } from "./RootScreen";

function renderAt(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/" element={<RootScreen />} />
        <Route path="/admin" element={<div>panel admin</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("RootScreen", () => {
  it("muestra la landing pública cuando no hay sesión", () => {
    mockUseAuth.mockReturnValue({ status: "UNAUTHENTICATED" });
    renderAt("/");
    expect(screen.getByText("VERIXC")).toBeInTheDocument();
    expect(screen.queryByText("panel admin")).not.toBeInTheDocument();
  });

  it("redirige a /admin cuando hay sesión autenticada", () => {
    mockUseAuth.mockReturnValue({ status: "AUTHENTICATED" });
    renderAt("/");
    expect(screen.getByText("panel admin")).toBeInTheDocument();
  });

  it("muestra la landing mientras el estado de sesión está cargando", () => {
    mockUseAuth.mockReturnValue({ status: "LOADING" });
    renderAt("/");
    expect(screen.getByText("VERIXC")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `cd apps/web && npx vitest run src/app/RootScreen.test.tsx`
Expected: FAIL — `Cannot find module './RootScreen'`.

- [ ] **Step 3: Implementar `RootScreen`**

`apps/web/src/app/RootScreen.tsx`:
```tsx
import { Navigate } from "react-router-dom";
import { useAuth } from "../features/auth/hooks/AuthContext";
import { LandingScreen } from "../features/landing/LandingScreen";

export function RootScreen() {
  const { status } = useAuth();

  if (status === "AUTHENTICATED") {
    return <Navigate to="/admin" replace />;
  }

  return <LandingScreen />;
}
```

Este componente importa `LandingScreen`, que se construye en las Tareas 7-9. Hasta que exista, el test de este Step fallará por un import roto — es esperado; el Step 4 (verde) solo se confirma después de la Tarea 7 (ver nota abajo).

- [ ] **Step 4: Crear un `LandingScreen` mínimo temporal para desbloquear el test**

Para no dejar este componente roto entre tareas, crea ahora el archivo `apps/web/src/features/landing/LandingScreen.tsx` con el contenido mínimo que la Tarea 7 va a expandir:
```tsx
export function LandingScreen() {
  return <div>VERIXC</div>;
}
```

- [ ] **Step 5: Confirmar que pasa**

Run: `npx vitest run src/app/RootScreen.test.tsx`
Expected: PASS (3 tests).

- [ ] **Step 6: Actualizar `AppRouter.tsx` — mover el dashboard a `/admin`, agregar `RootScreen` en `"/"`**

Leer `apps/web/src/app/AppRouter.tsx` primero (ya confirmado en el spec: hoy `"/"` está dentro de `AuthenticatedRoutes` apuntando a `DashboardPlaceholderScreen`). Cambios:

1. Import nuevo: `import { RootScreen } from "./RootScreen";`
2. Dentro de `AuthenticatedRoutes()`, cambiar `<Route path="/" element={<DashboardPlaceholderScreen />} />` por `<Route path="/admin" element={<DashboardPlaceholderScreen />} />`.
3. Dentro de `AppRouter()`, agregar `<Route path="/" element={<RootScreen />} />` como primera ruta pública (antes de `/participar`).

- [ ] **Step 7: Actualizar el link del logo en `AppShell.tsx`**

En `apps/web/src/shared/components/AppShell.tsx:18`, cambiar `<Link to="/" ...>` por `<Link to="/admin" ...>` — es el único cambio en ese archivo en esta tarea (el rediseño visual completo de `AppShell` es la Tarea 16).

- [ ] **Step 8: Verificación de tres capas**

1. `git diff apps/web/src/app/AppRouter.tsx apps/web/src/shared/components/AppShell.tsx` — confirmar que el único cambio es de rutas/target de `Link`, sin tocar imports de hooks ni lógica.
2. Run: `npx vitest run` — Expected: PASS (incluye los tests existentes de `AppRouter`/`Gate`/`AppShell`, que pueden necesitar releerse si asumen `"/"` como dashboard — ajustar solo sus rutas de prueba, nunca sus aserciones de comportamiento).
3. Verificación visual manual: no aplica todavía (se hace en la Tarea 9, al cerrar el bloque Landing completo).

- [ ] **Step 9: Commit**

```bash
git add apps/web/src/app/RootScreen.tsx apps/web/src/app/RootScreen.test.tsx apps/web/src/app/AppRouter.tsx apps/web/src/shared/components/AppShell.tsx apps/web/src/features/landing
git commit -m "feat: add RootScreen (session-aware landing dispatch, único exception de enrutamiento) and move admin dashboard to /admin"
```

---

### Task 7: `LandingScreen` — Hero, Cómo funciona, Transparencia

**Files:**
- Modify: `apps/web/src/features/landing/LandingScreen.tsx`
- Create: `apps/web/src/features/landing/LandingScreen.test.tsx`
- Modify: `apps/web/src/shared/copy.ts`

**Interfaces:**
- Consumes: `Button`, `Card`, `CardHeader`, `CardTitle`, `CardContent` (Fase 1); `PublicShell` (sin cambios de comportamiento, redise��ado en Tarea 10 — se consume aquí en su forma actual y se beneficia automáticamente del rediseño de esa tarea).
- Produce: namespace `copy.landing` en `copy.ts`; `LandingScreen` ahora con las 3 primeras secciones.

- [ ] **Step 1: Copy**

En `apps/web/src/shared/copy.ts`, agregar antes del cierre `} as const;`:
```ts
  landing: {
    heroTitle: "VERIXC",
    heroSubtitle: "Campañas promocionales verificables con blockchain",
    heroTagline: "Cada resultado puede ser verificado por ti mismo.",
    heroCta: "Ver campañas",
    howItWorksTitle: "¿Cómo funciona?",
    howItWorksSteps: [
      "Selecciona tus números.",
      "Realiza tu pago.",
      "El sistema verifica tu transacción.",
      "Participas automáticamente.",
      "El resultado se genera mediante blockchain o lotería oficial.",
    ],
    transparencyTitle: "Transparencia",
    transparencyItems: [
      "Blockchain verificable.",
      "Loterías oficiales.",
      "Auditoría pública.",
      "PDF verificable.",
      "Hash SHA256.",
    ],
  },
```

- [ ] **Step 2: Test que falla**

`apps/web/src/features/landing/LandingScreen.test.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../shared/api/http-client", async () => {
  const actual = await vi.importActual<typeof import("../../shared/api/http-client")>("../../shared/api/http-client");
  return { ...actual, apiFetch: vi.fn().mockResolvedValue(null) };
});

import { copy } from "../../shared/copy";
import { LandingScreen } from "./LandingScreen";

function renderScreen() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <LandingScreen />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("LandingScreen", () => {
  it("muestra el hero con el slogan oficial y el CTA hacia /participar", () => {
    renderScreen();
    expect(screen.getByText(copy.landing.heroSubtitle)).toBeInTheDocument();
    expect(screen.getByText(copy.landing.heroTagline)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: copy.landing.heroCta })).toHaveAttribute("href", "/participar");
  });

  it("muestra los 5 pasos de Cómo funciona", () => {
    renderScreen();
    copy.landing.howItWorksSteps.forEach((step) => {
      expect(screen.getByText(step)).toBeInTheDocument();
    });
  });

  it("muestra los 5 puntos de Transparencia", () => {
    renderScreen();
    copy.landing.transparencyItems.forEach((item) => {
      expect(screen.getByText(item)).toBeInTheDocument();
    });
  });
});
```

- [ ] **Step 3: Confirmar que falla**

Run: `cd apps/web && npx vitest run src/features/landing/LandingScreen.test.tsx`
Expected: FAIL — el hero/pasos/transparencia no existen todavía (el archivo actual solo tiene `<div>VERIXC</div>`).

- [ ] **Step 4: Implementar**

`apps/web/src/features/landing/LandingScreen.tsx`:
```tsx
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
```

- [ ] **Step 5: Confirmar que pasa**

Run: `npx vitest run src/features/landing/LandingScreen.test.tsx`
Expected: PASS (3 tests).

- [ ] **Step 6: Regresión + commit**

Run: `npx vitest run` — Expected: PASS.

```bash
git add apps/web/src/shared/copy.ts apps/web/src/features/landing/LandingScreen.tsx apps/web/src/features/landing/LandingScreen.test.tsx
git commit -m "feat: add Landing Hero, Cómo funciona, Transparencia sections"
```

---

### Task 8: `LandingScreen` — Campañas activas + Últimos ganadores

**Files:**
- Modify: `apps/web/src/features/landing/LandingScreen.tsx`
- Modify: `apps/web/src/features/landing/LandingScreen.test.tsx`
- Modify: `apps/web/src/shared/copy.ts`

**Interfaces:**
- Consumes: `GET /public/campaigns` (ya existente, Módulo 3); `GET /public/winners/recent` (Tarea 5).

- [ ] **Step 1: Copy adicional**

Agregar dentro de `landing: { ... }` en `copy.ts`:
```ts
    activeCampaignsTitle: "Campañas activas",
    noActiveCampaigns: "No hay campañas activas en este momento.",
    recentWinnersTitle: "Últimos ganadores",
    noRecentWinners: "Todavía no hay ganadores registrados.",
    winnerNumbersLabel: "Números ganadores",
```

- [ ] **Step 2: Test que falla**

Agregar a `LandingScreen.test.tsx`, reemplazando el mock de `apiFetch` por uno sensible a la ruta (mismo patrón `mockApiByPath` ya usado en `PublicEventScreen.test.tsx` y `PublicCampaignScreen.test.tsx` — confirma releyendo esos archivos si hace falta el detalle exacto del helper):
```tsx
  it("muestra las campañas activas reales vía GET /public/campaigns", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) => {
      if (path === "/public/campaigns") return Promise.resolve([{ id: "c1", name: "Festival Cripto", currency: "USDT_BEP20", eventCount: 2 }]);
      if (path === "/public/winners/recent") return Promise.resolve([]);
      return Promise.resolve(null);
    });
    renderScreen();
    expect(await screen.findByText("Festival Cripto")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Festival Cripto/ })).toHaveAttribute("href", "/participar/c1");
  });

  it("muestra los últimos ganadores reales vía GET /public/winners/recent", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((path: string) => {
      if (path === "/public/campaigns") return Promise.resolve([]);
      if (path === "/public/winners/recent") {
        return Promise.resolve([
          { eventDrawWinnerId: "w1", campaignId: "c1", campaignName: "Festival Cripto", eventId: "e1", eventName: "Evento 1", prizeDescription: "100 USDT", publicName: "Ana Pérez", numbers: [7], createdAt: "2026-11-01T00:00:00.000Z", delivery: null },
        ]);
      }
      return Promise.resolve(null);
    });
    renderScreen();
    expect(await screen.findByText("Ana Pérez")).toBeInTheDocument();
    expect(screen.getByText("100 USDT")).toBeInTheDocument();
  });
```

Nota: esto requiere cambiar el `vi.mock` inicial del archivo (que hoy resuelve `apiFetch` a `null` siempre) por el patrón `mockImplementation` estándar del proyecto — ajustar el `beforeEach`/mock global del archivo de test en este mismo paso.

- [ ] **Step 3: Confirmar que falla**

Run: `npx vitest run src/features/landing/LandingScreen.test.tsx`
Expected: FAIL — las secciones de campañas/ganadores no existen todavía.

- [ ] **Step 4: Implementar**

Agregar a `LandingScreen.tsx` (imports nuevos: `useQuery` de `@tanstack/react-query`, `apiFetch` de `../../shared/api/http-client`):
```tsx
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
```

Dentro del componente, antes del `return`:
```tsx
  const campaignsQuery = useQuery({
    queryKey: ["public", "campaigns"],
    queryFn: () => apiFetch<ActiveCampaignSummary[]>("/public/campaigns"),
  });
  const recentWinnersQuery = useQuery({
    queryKey: ["public", "winners", "recent"],
    queryFn: () => apiFetch<RecentWinner[]>("/public/winners/recent"),
  });
```

Nuevas secciones en el JSX, entre "Transparencia" y el cierre de `</PublicShell>`:
```tsx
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
```

- [ ] **Step 5: Confirmar que pasa**

Run: `npx vitest run src/features/landing/LandingScreen.test.tsx`
Expected: PASS (5 tests).

- [ ] **Step 6: Regresión + commit**

Run: `npx vitest run` — Expected: PASS.

```bash
git add apps/web/src/shared/copy.ts apps/web/src/features/landing/LandingScreen.tsx apps/web/src/features/landing/LandingScreen.test.tsx
git commit -m "feat: add Landing Campañas activas and Últimos ganadores sections"
```

---

### Task 9: `LandingScreen` — Auditoría pública + FAQ (`Accordion`) + checkpoint visual del bloque Landing

**Files:**
- Create: `apps/web/src/shared/components/ui/accordion.tsx`
- Create: `apps/web/src/shared/components/ui/accordion.test.tsx`
- Modify: `apps/web/src/features/landing/LandingScreen.tsx`
- Modify: `apps/web/src/features/landing/LandingScreen.test.tsx`
- Modify: `apps/web/src/shared/copy.ts`
- Modify: `apps/web/package.json` (dependencia `@radix-ui/react-accordion`)

**Interfaces:**
- Produce: `Accordion`, `AccordionItem`, `AccordionTrigger`, `AccordionContent` (wrapper de `@radix-ui/react-accordion`).

- [ ] **Step 1: Instalar dependencia**

```bash
cd apps/web && npm install @radix-ui/react-accordion
```

- [ ] **Step 2: Test que falla — `Accordion`**

`apps/web/src/shared/components/ui/accordion.test.tsx`:
```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "./accordion";

describe("Accordion", () => {
  it("expande el contenido al hacer click en el trigger", async () => {
    const user = userEvent.setup();
    render(
      <Accordion type="single" collapsible>
        <AccordionItem value="q1">
          <AccordionTrigger>¿Qué es VERIXC?</AccordionTrigger>
          <AccordionContent>Una plataforma verificable.</AccordionContent>
        </AccordionItem>
      </Accordion>,
    );

    expect(screen.queryByText("Una plataforma verificable.")).not.toBeVisible();
    await user.click(screen.getByText("¿Qué es VERIXC?"));
    expect(screen.getByText("Una plataforma verificable.")).toBeVisible();
  });
});
```

- [ ] **Step 3: Confirmar que falla**

Run: `npx vitest run src/shared/components/ui/accordion.test.tsx`
Expected: FAIL — `Cannot find module './accordion'`.

- [ ] **Step 4: Implementar `Accordion`**

`apps/web/src/shared/components/ui/accordion.tsx`:
```tsx
import { ComponentPropsWithoutRef, ElementRef, forwardRef } from "react";
import * as AccordionPrimitive from "@radix-ui/react-accordion";
import { cn } from "../../lib/utils";

export const Accordion = AccordionPrimitive.Root;

export const AccordionItem = forwardRef<
  ElementRef<typeof AccordionPrimitive.Item>,
  ComponentPropsWithoutRef<typeof AccordionPrimitive.Item>
>(({ className, ...props }, ref) => (
  <AccordionPrimitive.Item ref={ref} className={cn("border-b border-white/10", className)} {...props} />
));
AccordionItem.displayName = "AccordionItem";

export const AccordionTrigger = forwardRef<
  ElementRef<typeof AccordionPrimitive.Trigger>,
  ComponentPropsWithoutRef<typeof AccordionPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
  <AccordionPrimitive.Header className="flex">
    <AccordionPrimitive.Trigger
      ref={ref}
      className={cn(
        "flex flex-1 items-center justify-between py-4 text-left text-sm font-semibold text-text-primary transition-colors hover:text-brand-primary",
        className,
      )}
      {...props}
    >
      {children}
    </AccordionPrimitive.Trigger>
  </AccordionPrimitive.Header>
));
AccordionTrigger.displayName = "AccordionTrigger";

export const AccordionContent = forwardRef<
  ElementRef<typeof AccordionPrimitive.Content>,
  ComponentPropsWithoutRef<typeof AccordionPrimitive.Content>
>(({ className, children, ...props }, ref) => (
  <AccordionPrimitive.Content
    ref={ref}
    className="overflow-hidden text-sm text-text-secondary data-[state=closed]:hidden"
    {...props}
  >
    <div className={cn("pb-4", className)}>{children}</div>
  </AccordionPrimitive.Content>
));
AccordionContent.displayName = "AccordionContent";
```

- [ ] **Step 5: Confirmar que pasa**

Run: `npx vitest run src/shared/components/ui/accordion.test.tsx`
Expected: PASS.

- [ ] **Step 6: Copy + test de la landing**

Agregar a `copy.landing` en `copy.ts`:
```ts
    auditTitle: "Auditoría pública",
    auditDescription: "Cada evento tiene su propio registro de auditoría: bloque utilizado, hash, fórmula, resultado, PDF oficial y su SHA256.",
    auditCta: "Explora las campañas",
    faqTitle: "Preguntas frecuentes",
    faqItems: [
      { question: "¿Qué es VERIXC?", answer: "Una plataforma de campañas promocionales verificables mediante blockchain y loterías oficiales." },
      { question: "¿Cómo se garantiza que el sorteo es justo?", answer: "El resultado se calcula a partir de un bloque de blockchain ya finalizado, o de una lotería oficial pública — nunca por decisión manual." },
      { question: "¿Qué pasa si nadie compró el número ganador?", answer: "El evento queda registrado como 'sin ganador' en el historial de auditoría público de ese evento." },
      { question: "¿Cómo verifico un resultado yo mismo?", answer: "Cada evento tiene una pantalla de auditoría pública con el bloque, el hash, la fórmula y el PDF oficial descargable." },
      { question: "¿Qué monedas se aceptan?", answer: "USDT y USDC sobre la red BNB Smart Chain (BEP20)." },
      { question: "¿Cómo contacto soporte?", answer: "Usa el botón de soporte flotante disponible en cualquier pantalla pública." },
    ],
```

Agregar a `LandingScreen.test.tsx`:
```tsx
  it("muestra el CTA de auditoría pública hacia /participar", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    renderScreen();
    expect(await screen.findByRole("link", { name: copy.landing.auditCta })).toHaveAttribute("href", "/participar");
  });

  it("el acordeón de FAQ expande cada pregunta al hacer click", async () => {
    (apiFetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    const user = userEvent.setup();
    renderScreen();
    const firstQuestion = copy.landing.faqItems[0];
    await user.click(await screen.findByText(firstQuestion.question));
    expect(screen.getByText(firstQuestion.answer)).toBeVisible();
  });
```

(agregar `import userEvent from "@testing-library/user-event";` al inicio del archivo si no está ya presente).

- [ ] **Step 7: Confirmar que falla**

Run: `npx vitest run src/features/landing/LandingScreen.test.tsx`
Expected: FAIL — bloques de auditoría/FAQ no existen todavía.

- [ ] **Step 8: Implementar**

Agregar a `LandingScreen.tsx` (import nuevo: `Accordion, AccordionContent, AccordionItem, AccordionTrigger` de `../../shared/components/ui/accordion`), antes del cierre `</PublicShell>`:
```tsx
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
```

- [ ] **Step 9: Confirmar que pasa**

Run: `npx vitest run src/features/landing/LandingScreen.test.tsx`
Expected: PASS (7 tests).

- [ ] **Step 10: Regresión completa**

Run: `npx vitest run` — Expected: PASS.

- [ ] **Step 11: Checkpoint visual manual — bloque Landing (obligatorio, spec §9.3)**

Con el stack de desarrollo corriendo (`pnpm --filter api dev` y `pnpm --filter web dev`, o `pnpm dev` desde la raíz), navegar en un navegador real (Playwright MCP disponible) a `http://localhost:5173/` sin sesión iniciada — confirmar visualmente: los 7 bloques se renderizan en orden, el gradiente de marca se usa con moderación (no como fondo de sección completa), no hay glassmorphism ni sombras exageradas, el botón "Ver campañas" navega a `/participar`, el acordeón de FAQ expande/colapsa. Luego, con una sesión de Super Admin iniciada (usar credenciales de desarrollo ya sembradas), navegar a `http://localhost:5173/` y confirmar la redirección automática a `/admin`.

- [ ] **Step 12: Commit**

```bash
git add apps/web/package.json apps/web/package-lock.json apps/web/src/shared/components/ui/accordion.tsx apps/web/src/shared/components/ui/accordion.test.tsx apps/web/src/shared/copy.ts apps/web/src/features/landing
git commit -m "feat: add Landing Auditoría pública and FAQ sections, close Landing block"
```

---

## FASE 4 — Pantallas públicas de prioridad alta

### Task 10: `PublicShell.tsx`

**Files:**
- Modify: `apps/web/src/features/public/PublicShell.tsx`
- Modify: `apps/web/src/features/public/PublicShell.test.tsx`

**Interfaces:**
- Consumes: `Button` (Fase 1).

Leer `apps/web/src/features/public/PublicShell.tsx` y `PublicShell.test.tsx` reales antes de escribir esta tarea en detalle (contenido ya confirmado en este plan más arriba, en la sección de exploración — reutilízalo como punto de partida, pero vuelve a leer el archivo real al ejecutar, por si cambió).

- [ ] **Step 1: Confirmar el test actual sigue pasando (baseline)**

Run: `cd apps/web && npx vitest run src/features/public/PublicShell.test.tsx`
Expected: PASS (estado antes de tocar el archivo).

- [ ] **Step 2: Redise��ar manteniendo la interfaz pública idéntica**

Cambios de composición (sin tocar `useQuery`, `queryKey`, ni la interfaz `ActiveSupportChannel`):
- El `<nav>` gana un borde inferior más definido y el logo mantiene el mismo `<Link to="/participar">` con el mismo texto — solo ajustar clases de padding/tipografía.
- El botón flotante de soporte (`<a href={...}>`) se reemplaza por `<Button asChild>` envolviendo el mismo `<a>` con los mismos atributos (`href`, `target="_blank"`, `rel="noreferrer"`) — el test existente que verifica `getByRole("link", ...)` con esos atributos debe seguir pasando sin cambiar su aserción, solo porque el elemento subyacente sigue siendo un `<a>` real (ver nota de accesibilidad del spec §7).

Ejemplo concreto del botón flotante:
```tsx
      {supportChannelQuery.data && (
        <Button asChild className="fixed bottom-4 right-4 rounded-full shadow-lg">
          <a href={supportChannelQuery.data.link} target="_blank" rel="noreferrer">
            {copy.public.contactSupportButton}
          </a>
        </Button>
      )}
```

- [ ] **Step 3: Verificación de tres capas**

1. `git diff apps/web/src/features/public/PublicShell.tsx` — confirmar que solo cambió JSX/clases/el import nuevo de `Button`.
2. Run: `npx vitest run src/features/public/PublicShell.test.tsx` — Expected: PASS sin cambiar aserciones.
3. Visual: se verifica en conjunto con cada pantalla que lo consume (no aplica un checkpoint aislado para este archivo).

- [ ] **Step 4: Regresión + commit**

Run: `npx vitest run` — Expected: PASS (afecta a todas las pantallas públicas que envuelve).

```bash
git add apps/web/src/features/public/PublicShell.tsx
git commit -m "feat: redesign PublicShell nav and support button with shadcn Button"
```

---

### Task 11: `PublicCatalogScreen`

**Files:**
- Modify: `apps/web/src/features/public/PublicCatalogScreen.tsx`
- Modify: `apps/web/src/features/public/PublicCatalogScreen.test.tsx`

**Interfaces:**
- Consumes: `Card`, `CardHeader`, `CardTitle`, `Badge` (Fase 1).

Estado actual confirmado (ver exploración de este plan): lista plana `<ul><li className="rounded bg-surface-secondary p-3">` con un `<Link>` por campaña.

- [ ] **Step 1: Confirmar baseline**

Run: `cd apps/web && npx vitest run src/features/public/PublicCatalogScreen.test.tsx`
Expected: PASS.

- [ ] **Step 2: Rediseñar**

Reemplazar el `<ul>` por un grid de `Card`, manteniendo el mismo `<Link to={...}>` como envoltorio (para no romper `getByRole("link", ...)` de los tests existentes) y el mismo dato `campaign.currency`/`eventCount` mostrado, ahora como `Badge`:
```tsx
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {campaignsQuery.data?.map((campaign) => (
          <Link key={campaign.id} to={`/participar/${campaign.id}`}>
            <Card className="transition-colors hover:border-brand-primary">
              <CardHeader>
                <CardTitle>{campaign.name}</CardTitle>
                <Badge variant="neutral">{campaign.currency} · {copy.campaigns.eventCountLabel(campaign.eventCount)}</Badge>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
```

- [ ] **Step 3: Verificación de tres capas**

1. `git diff` — solo JSX/imports visuales.
2. Run: `npx vitest run src/features/public/PublicCatalogScreen.test.tsx` — Expected: PASS.
3. Visual: se verifica en el checkpoint de la Tarea 15.

- [ ] **Step 4: Regresión + commit**

Run: `npx vitest run` — Expected: PASS.

```bash
git add apps/web/src/features/public/PublicCatalogScreen.tsx
git commit -m "feat: redesign PublicCatalogScreen with Card grid"
```

---

### Task 12: `PublicCampaignScreen`

**Files:**
- Modify: `apps/web/src/features/public/PublicCampaignScreen.tsx`
- Modify: `apps/web/src/features/public/PublicCampaignScreen.test.tsx`

**Interfaces:**
- Consumes: `Card`, `CardHeader`, `CardTitle` (Fase 1).

Estado actual confirmado: header con imagen opcional + descripción, lista plana de eventos.

- [ ] **Step 1: Confirmar baseline**

Run: `npx vitest run src/features/public/PublicCampaignScreen.test.tsx`
Expected: PASS.

- [ ] **Step 2: Rediseñar**

Header tipo hero de campaña (imagen grande si existe, nombre, descripción — mismo `campaign.imageUrl`/`campaign.name`/`campaign.description`, sin cambiar el `alt` del `<img>` existente), y grid de `Card` para los eventos (mismo `<Link to={...}>` envolvente):
```tsx
      {campaign.imageUrl && (
        <img src={campaign.imageUrl} alt={campaign.name} className="mb-6 max-h-64 w-full rounded-card object-cover" />
      )}
      <h1 className="mb-2 text-2xl font-bold text-text-primary">{campaign.name}</h1>
      <p className="mb-8 text-text-secondary">{campaign.description}</p>

      <h2 className="mb-4 text-lg font-semibold text-text-primary">{copy.public.eventsTitle}</h2>
      {eventsQuery.data?.length === 0 && <p className="text-text-secondary">{copy.public.noEvents}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        {eventsQuery.data?.map((event) => (
          <Link key={event.id} to={`/participar/${campaignId}/${event.id}`}>
            <Card className="transition-colors hover:border-brand-primary">
              <CardHeader>
                <CardTitle>{event.name}</CardTitle>
                <p className="text-sm text-text-secondary">{event.prizeDescription}</p>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
```

- [ ] **Step 3: Verificación de tres capas**

1. `git diff` — solo JSX/imports visuales.
2. Run: `npx vitest run src/features/public/PublicCampaignScreen.test.tsx` — Expected: PASS.
3. Visual: checkpoint de la Tarea 15.

- [ ] **Step 4: Regresión + commit**

```bash
git add apps/web/src/features/public/PublicCampaignScreen.tsx
git commit -m "feat: redesign PublicCampaignScreen with hero header and Card grid"
```

---

### Task 13: `PublicEventScreen` (introduce `Input`/`Label`/`Separator`)

**Files:**
- Create: `apps/web/src/shared/components/ui/input.tsx`
- Create: `apps/web/src/shared/components/ui/input.test.tsx`
- Create: `apps/web/src/shared/components/ui/label.tsx`
- Create: `apps/web/src/shared/components/ui/label.test.tsx`
- Create: `apps/web/src/shared/components/ui/separator.tsx`
- Modify: `apps/web/src/features/public/PublicEventScreen.tsx`
- Modify: `apps/web/src/features/public/PublicEventScreen.test.tsx`
- Modify: `apps/web/package.json` (`@radix-ui/react-label`, `@radix-ui/react-separator`)

**Interfaces:**
- Produce: `Input` (wrapper de `<input>`), `Label` (wrapper de `@radix-ui/react-label`), `Separator` (wrapper de `@radix-ui/react-separator`).
- Consumes: `Card`, `Badge`, `Button` (Fase 1).

Esta es la pantalla pública más compleja: cart, selector de números, captcha Turnstile, formulario de datos del comprador. Leer `apps/web/src/features/public/PublicEventScreen.tsx` y `.test.tsx` reales al ejecutar esta tarea (contenido de referencia ya confirmado más arriba en este plan) — el Turnstile (`<div ref={captchaRef} />`) y toda su lógica de `useEffect` **no se tocan de ninguna forma**, ni su posición relativa al resto del formulario.

- [ ] **Step 1: Instalar dependencias**

```bash
cd apps/web && npm install @radix-ui/react-label @radix-ui/react-separator
```

- [ ] **Step 2: Test que falla — `Input`**

`apps/web/src/shared/components/ui/input.test.tsx`:
```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Input } from "./input";

describe("Input", () => {
  it("renderiza un <input> real que acepta value/onChange", () => {
    const onChange = vi.fn();
    render(<Input aria-label="campo" value="hola" onChange={onChange} />);
    const input = screen.getByLabelText("campo") as HTMLInputElement;
    expect(input.value).toBe("hola");
    expect(input.tagName).toBe("INPUT");
  });
});
```

- [ ] **Step 3: Confirmar que falla**

Run: `npx vitest run src/shared/components/ui/input.test.tsx`
Expected: FAIL — `Cannot find module './input'`.

- [ ] **Step 4: Implementar `Input`**

`apps/web/src/shared/components/ui/input.tsx`:
```tsx
import { InputHTMLAttributes, forwardRef } from "react";
import { cn } from "../../lib/utils";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => (
    <input
      type={type}
      ref={ref}
      className={cn(
        "flex h-10 w-full rounded-md border border-white/10 bg-surface-secondary px-3 py-2 text-sm text-text-primary placeholder:text-text-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand-primary disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";
```

- [ ] **Step 5: Confirmar que pasa**

Run: `npx vitest run src/shared/components/ui/input.test.tsx`
Expected: PASS.

- [ ] **Step 6: Test que falla — `Label`**

`apps/web/src/shared/components/ui/label.test.tsx`:
```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Label } from "./label";
import { Input } from "./input";

describe("Label", () => {
  it("asocia el label con su input vía htmlFor/id, igual que un <label> nativo", () => {
    render(
      <>
        <Label htmlFor="email">Correo</Label>
        <Input id="email" />
      </>,
    );
    expect(screen.getByLabelText("Correo")).toBeInTheDocument();
  });
});
```

- [ ] **Step 7: Confirmar que falla**

Run: `npx vitest run src/shared/components/ui/label.test.tsx`
Expected: FAIL — `Cannot find module './label'`.

- [ ] **Step 8: Implementar `Label` y `Separator`**

`apps/web/src/shared/components/ui/label.tsx`:
```tsx
import { ComponentPropsWithoutRef, ElementRef, forwardRef } from "react";
import * as LabelPrimitive from "@radix-ui/react-label";
import { cn } from "../../lib/utils";

export const Label = forwardRef<
  ElementRef<typeof LabelPrimitive.Root>,
  ComponentPropsWithoutRef<typeof LabelPrimitive.Root>
>(({ className, ...props }, ref) => (
  <LabelPrimitive.Root ref={ref} className={cn("mb-1 block text-sm text-text-secondary", className)} {...props} />
));
Label.displayName = "Label";
```

`apps/web/src/shared/components/ui/separator.tsx`:
```tsx
import { ComponentPropsWithoutRef, ElementRef, forwardRef } from "react";
import * as SeparatorPrimitive from "@radix-ui/react-separator";
import { cn } from "../../lib/utils";

export const Separator = forwardRef<
  ElementRef<typeof SeparatorPrimitive.Root>,
  ComponentPropsWithoutRef<typeof SeparatorPrimitive.Root>
>(({ className, orientation = "horizontal", decorative = true, ...props }, ref) => (
  <SeparatorPrimitive.Root
    ref={ref}
    decorative={decorative}
    orientation={orientation}
    className={cn("shrink-0 bg-white/10", orientation === "horizontal" ? "h-px w-full" : "h-full w-px", className)}
    {...props}
  />
));
Separator.displayName = "Separator";
```

- [ ] **Step 9: Confirmar que pasa**

Run: `npx vitest run src/shared/components/ui/label.test.tsx`
Expected: PASS.

- [ ] **Step 10: Confirmar baseline de `PublicEventScreen`**

Run: `npx vitest run src/features/public/PublicEventScreen.test.tsx`
Expected: PASS (14 tests, según el estado confirmado al final del Módulo 7).

- [ ] **Step 11: Rediseñar `PublicEventScreen`**

Leer el archivo real primero. Cambios de composición, sin tocar ningún `useState`/`useQuery`/`useMutation`/handler/el `useEffect` de Turnstile:

- El bloque de nombre/premio/nota de lotería/link de auditoría pasa a vivir dentro de un `Card` de resumen.
- El selector de número (`<label htmlFor="numberInput">` + `<input id="numberInput">` + botón "Agregar") usa `Label`+`Input`+`Button`, mismos `id`/`onChange`/`onKeyDown`.
- Cada entrada del carrito (hoy `<li className="flex items-center justify-between rounded bg-surface-secondary px-3 py-2">`) pasa a un `Badge` removible con el número formateado y el botón de quitar.
- Un `Separator` entre el bloque de selección/carrito y el formulario de datos del comprador.
- El formulario completo (`publicName`/`whatsapp`/`telegram`/`email`) vive dentro de un `Card`, cada campo usando `Label`+`Input` con los mismos `id`/`value`/`onChange`/`required`.
- El widget de Turnstile (`<div ref={captchaRef} />`) permanece exactamente en su posición actual dentro del formulario, sin envolverlo en ningún componente nuevo que pueda alterar su montaje en el DOM.
- El botón de submit final usa `Button` con las mismas condiciones de `disabled`.

- [ ] **Step 12: Verificación de tres capas**

1. `git diff apps/web/src/features/public/PublicEventScreen.tsx` — confirmar exhaustivamente que ningún hook, handler, ni el `useEffect` de Turnstile cambiaron — solo el JSX que los envuelve.
2. Run: `npx vitest run src/features/public/PublicEventScreen.test.tsx` — Expected: PASS, mismas 14 aserciones (ajustar únicamente selectores si algún elemento cambió de contenedor).
3. Visual: checkpoint de la Tarea 15.

- [ ] **Step 13: Regresión + commit**

```bash
git add apps/web/package.json apps/web/package-lock.json apps/web/src/shared/components/ui/input.tsx apps/web/src/shared/components/ui/input.test.tsx apps/web/src/shared/components/ui/label.tsx apps/web/src/shared/components/ui/label.test.tsx apps/web/src/shared/components/ui/separator.tsx apps/web/src/features/public/PublicEventScreen.tsx
git commit -m "feat: add Input/Label/Separator primitives, redesign PublicEventScreen"
```

---

### Task 14: `OrderConfirmationScreen`

**Files:**
- Modify: `apps/web/src/features/public/OrderConfirmationScreen.tsx`
- Modify: `apps/web/src/features/public/OrderConfirmationScreen.test.tsx`

**Interfaces:**
- Consumes: `Card`, `Badge`, `Button`, `Input`, `Label` (Fase 1 + Tarea 13).

Estado actual confirmado: encabezado de estado, temporizador de expiración, resumen de cantidad/total/números, notas de estado (`REQUIERE_REVISION`/`RECHAZADA`/exceso), bloque "cómo pagar" con QR y dirección copiable, formulario de hash de transacción.

- [ ] **Step 1: Confirmar baseline**

Run: `cd apps/web && npx vitest run src/features/public/OrderConfirmationScreen.test.tsx`
Expected: PASS.

- [ ] **Step 2: Rediseñar**

Leer el archivo real primero. Envolver el resumen de orden en un `Card`, el estado (`order.status`) como `Badge` con la variante correspondiente (`success` para `APROBADA`, `warning` para `REQUIERE_REVISION`/`PAGO_EN_VERIFICACION`, `danger` para `RECHAZADA`/`EXPIRADA`/`CANCELADA`, `neutral` para `RESERVADA`), el bloque "cómo pagar" (QR + dirección + botón copiar) dentro de otro `Card`, y el formulario de hash con `Label`+`Input`+`Button` — mismos `useQuery`/`useMutation`/`useEffect` (incluido el `setInterval` del temporizador y el `QRCode.toDataURL`), mismas funciones `handleCopyAddress`/`handleSubmit`/`resolveStatusMessage` sin tocar.

- [ ] **Step 3: Verificación de tres capas**

1. `git diff apps/web/src/features/public/OrderConfirmationScreen.tsx` — confirmar que los 3 `useEffect`/`useMutation`/`useQuery` existentes no cambiaron.
2. Run: `npx vitest run src/features/public/OrderConfirmationScreen.test.tsx` — Expected: PASS.
3. Visual: checkpoint de la Tarea 15.

- [ ] **Step 4: Regresión + commit**

```bash
git add apps/web/src/features/public/OrderConfirmationScreen.tsx
git commit -m "feat: redesign OrderConfirmationScreen with Card/Badge"
```

---

### Task 15: `EventAuditScreen` (estilo data-dense técnico) + checkpoint visual del bloque Pantallas Públicas

**Files:**
- Modify: `apps/web/src/features/public/EventAuditScreen.tsx`
- Modify: `apps/web/src/features/public/EventAuditScreen.test.tsx`

**Interfaces:**
- Consumes: `Card`, `Badge`, `Button`, `Input`, `Label` (Fase 1 + Tarea 13). **No introduce `Table`** (spec §4/§7 — se reserva para admin).

Estado actual confirmado (Tarea 11 del Módulo 7, ver este plan más arriba): estado pendiente/disponible del PDF, hash SHA256, historial de wallets, fórmula/bloque/resultado, historial de intentos, ganador+entrega, formulario de verificación de PDF.

- [ ] **Step 1: Confirmar baseline**

Run: `cd apps/web && npx vitest run src/features/public/EventAuditScreen.test.tsx`
Expected: PASS (3 tests).

- [ ] **Step 2: Rediseñar con estilo data-dense técnico**

Leer el archivo real primero. Cambios (sin tocar `useQuery`/`useMutation`/`handleVerify`/`setVerifyFile`):
- El hash SHA256 del PDF (`<span>{data.pdfReport.pdfSha256}</span>`, ya aislado en su propio `<span>` desde el Módulo 7) pasa a usar `font-mono text-base` para destacarlo como lo pide el estilo técnico.
- Cada entrada del historial de intentos usa `Badge` para la acción (`action`) en vez de texto plano.
- El bloque de fórmula/bloque/resultado/hash de blockchain usa `font-mono` para los valores (`blockNumber`, `blockHash`, `winningNumber`, `sha256Hash`), con sus etiquetas en tipografía normal — todo dentro de un `Card`.
- El formulario de verificación de PDF usa `Label`+`Button`, manteniendo el `<input type="file" id="verifyFile">` nativo (los tests usan `getByLabelText`/`user.upload`, que dependen de un `<input type="file">` real — no reemplazar por un componente de dropzone).
- Ningún `Table` en esta pantalla.

- [ ] **Step 3: Verificación de tres capas**

1. `git diff apps/web/src/features/public/EventAuditScreen.tsx` — confirmar que `useQuery`/`useMutation`/`handleVerify` no cambiaron.
2. Run: `npx vitest run src/features/public/EventAuditScreen.test.tsx` — Expected: PASS (3 tests).
3. Visual: se hace en el Step 4 de esta misma tarea (cierre del bloque).

- [ ] **Step 4: Checkpoint visual manual — bloque Pantallas Públicas (obligatorio, spec §9.3)**

Con el stack corriendo, navegar en navegador real por el flujo completo: `/participar` (catálogo) → click en una campaña → click en un evento → seleccionar números, ver el carrito, completar el formulario (sin enviar si no hay datos de prueba reales) → `/participar/:campaignId/:eventId/auditoria`. Confirmar visualmente en las 5 pantallas: consistencia del lenguaje flat premium, `EventAuditScreen` con la estética monoespaciada/técnica claramente diferenciada del resto, el widget de Turnstile sigue renderizando en `PublicEventScreen`, el QR sigue generándose en `OrderConfirmationScreen` (usar una orden real de prueba si hace falta, limpiándola después).

- [ ] **Step 5: Regresión completa de frontend + commit**

Run: `npx vitest run` — Expected: PASS.

```bash
git add apps/web/src/features/public/EventAuditScreen.tsx
git commit -m "feat: redesign EventAuditScreen with data-dense technical style, close Pantallas Públicas block"
```

---

## FASE 5 — Panel de administración (prioridad media)

### Task 16: `AppShell.tsx` (rediseño visual)

**Files:**
- Modify: `apps/web/src/shared/components/AppShell.tsx`
- Modify: `apps/web/src/shared/components/AppShell.test.tsx`

**Interfaces:**
- Consumes: `Button` (Fase 1).

Estado actual confirmado (post-Tarea 6, con el logo ya apuntando a `/admin`): nav superior con logo + links de rol + botón de logout.

- [ ] **Step 1: Confirmar baseline**

Run: `cd apps/web && npx vitest run src/shared/components/AppShell.test.tsx`
Expected: PASS.

- [ ] **Step 2: Rediseñar**

Leer el archivo real primero. Mejor jerarquía visual en el nav: borde inferior más definido, mismo agrupamiento de links por rol (`role === "SUPER_ADMIN"` / `role === "SUPER_ADMIN" || role === "OPERATOR"`, sin tocar esa condición), el botón de logout usa `Button variant="secondary" size="sm"` en vez de `<button className="text-sm ...">` — mismo `onClick={handleLogout}`.

- [ ] **Step 3: Verificación de tres capas**

1. `git diff apps/web/src/shared/components/AppShell.tsx` — confirmar que `useAuth()`/`handleLogout`/las condiciones de rol no cambiaron.
2. Run: `npx vitest run src/shared/components/AppShell.test.tsx` — Expected: PASS.
3. Visual: checkpoint de la Tarea 27 (cierre del módulo).

- [ ] **Step 4: Regresión + commit**

Run: `npx vitest run` — Expected: PASS (afecta a todas las pantallas admin).

```bash
git add apps/web/src/shared/components/AppShell.tsx
git commit -m "feat: redesign AppShell nav with shadcn Button"
```

---

### Task 17: `DashboardPlaceholderScreen` (home de `/admin`)

**Files:**
- Modify: `apps/web/src/app/DashboardPlaceholderScreen.tsx`
- Modify: `apps/web/src/app/DashboardPlaceholderScreen.test.tsx` (si existe; si no, crear uno mínimo)

**Interfaces:**
- Consumes: `Card` (Fase 1).

- [ ] **Step 1: Confirmar baseline**

Run: `cd apps/web && npx vitest run src/app/DashboardPlaceholderScreen.test.tsx`
Expected: PASS si el archivo existe; si no existe, continuar al Step 2 sin baseline previo.

- [ ] **Step 2: Rediseñar**

`apps/web/src/app/DashboardPlaceholderScreen.tsx`:
```tsx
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
```

- [ ] **Step 3: Verificación de tres capas + regresión**

Run: `npx vitest run` — Expected: PASS (el contenido `copy.dashboard.welcome` sigue presente, solo cambia su envoltorio).

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/app/DashboardPlaceholderScreen.tsx
git commit -m "feat: redesign DashboardPlaceholderScreen with Card"
```

---

### Task 18: `CampaignsListScreen` (introduce `Table`)

**Files:**
- Create: `apps/web/src/shared/components/ui/table.tsx`
- Create: `apps/web/src/shared/components/ui/table.test.tsx`
- Modify: `apps/web/src/features/campaigns/CampaignsListScreen.tsx`
- Modify: `apps/web/src/features/campaigns/CampaignsListScreen.test.tsx`

**Interfaces:**
- Produce: `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell` (plain HTML `<table>`, sin dependencia de Radix — shadcn `Table` no usa Radix).

- [ ] **Step 1: Test que falla — `Table`**

`apps/web/src/shared/components/ui/table.test.tsx`:
```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./table";

describe("Table", () => {
  it("renderiza un <table> HTML real con filas y columnas", () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Nombre</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Campaña X</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("Nombre")).toBeInTheDocument();
    expect(screen.getByText("Campaña X")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `cd apps/web && npx vitest run src/shared/components/ui/table.test.tsx`
Expected: FAIL — `Cannot find module './table'`.

- [ ] **Step 3: Implementar `Table`**

`apps/web/src/shared/components/ui/table.tsx`:
```tsx
import { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes, forwardRef } from "react";
import { cn } from "../../lib/utils";

export const Table = forwardRef<HTMLTableElement, HTMLAttributes<HTMLTableElement>>(
  ({ className, ...props }, ref) => (
    <div className="w-full overflow-auto">
      <table ref={ref} className={cn("w-full caption-bottom text-sm", className)} {...props} />
    </div>
  ),
);
Table.displayName = "Table";

export const TableHeader = forwardRef<HTMLTableSectionElement, HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => <thead ref={ref} className={cn("border-b border-white/10", className)} {...props} />,
);
TableHeader.displayName = "TableHeader";

export const TableBody = forwardRef<HTMLTableSectionElement, HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => <tbody ref={ref} className={cn(className)} {...props} />,
);
TableBody.displayName = "TableBody";

export const TableRow = forwardRef<HTMLTableRowElement, HTMLAttributes<HTMLTableRowElement>>(
  ({ className, ...props }, ref) => (
    <tr ref={ref} className={cn("border-b border-white/10 last:border-0 hover:bg-white/[0.03]", className)} {...props} />
  ),
);
TableRow.displayName = "TableRow";

export const TableHead = forwardRef<HTMLTableCellElement, ThHTMLAttributes<HTMLTableCellElement>>(
  ({ className, ...props }, ref) => (
    <th ref={ref} className={cn("h-10 px-3 text-left align-middle text-xs font-semibold text-text-secondary", className)} {...props} />
  ),
);
TableHead.displayName = "TableHead";

export const TableCell = forwardRef<HTMLTableCellElement, TdHTMLAttributes<HTMLTableCellElement>>(
  ({ className, ...props }, ref) => (
    <td ref={ref} className={cn("px-3 py-3 align-middle text-text-primary", className)} {...props} />
  ),
);
TableCell.displayName = "TableCell";
```

- [ ] **Step 4: Confirmar que pasa**

Run: `npx vitest run src/shared/components/ui/table.test.tsx`
Expected: PASS.

- [ ] **Step 5: Confirmar baseline de `CampaignsListScreen`**

Run: `npx vitest run src/features/campaigns/CampaignsListScreen.test.tsx`
Expected: PASS.

- [ ] **Step 6: Rediseñar `CampaignsListScreen`**

Leer el archivo real primero. Reemplazar `<ul><li>` por `Table` con las mismas columnas ya mostradas (nombre con link, estado, moneda, conteo de eventos, botón eliminar condicional), estado como `Badge`, sin tocar `useQuery`/`deleteMutation`/`handleDelete`:
```tsx
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{copy.campaigns.nameLabel}</TableHead>
            <TableHead>Estado</TableHead>
            <TableHead>Moneda</TableHead>
            <TableHead>Eventos</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {campaignsQuery.data?.map((campaign) => (
            <TableRow key={campaign.id}>
              <TableCell>
                <Link to={`/campaigns/${campaign.id}`} className="hover:text-brand-primary">{campaign.name}</Link>
              </TableCell>
              <TableCell><Badge variant={campaign.status === "ACTIVA" ? "success" : "neutral"}>{campaign.status}</Badge></TableCell>
              <TableCell>{campaign.currency}</TableCell>
              <TableCell>{campaign.eventCount}</TableCell>
              <TableCell>
                {campaign.status === "BORRADOR" && (
                  <Button variant="secondary" size="sm" onClick={() => handleDelete(campaign.id)}>{copy.campaigns.deleteButton}</Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
```

- [ ] **Step 7: Verificación de tres capas**

1. `git diff apps/web/src/features/campaigns/CampaignsListScreen.tsx` — confirmar que `useQuery`/`deleteMutation`/`handleDelete` no cambiaron.
2. Run: `npx vitest run src/features/campaigns/CampaignsListScreen.test.tsx` — Expected: PASS.
3. Visual: checkpoint de la Tarea 27.

- [ ] **Step 8: Regresión + commit**

```bash
git add apps/web/src/shared/components/ui/table.tsx apps/web/src/shared/components/ui/table.test.tsx apps/web/src/features/campaigns/CampaignsListScreen.tsx
git commit -m "feat: add Table primitive, redesign CampaignsListScreen"
```

---

### Task 19: `UsersScreen`

**Files:**
- Modify: `apps/web/src/features/users/UsersScreen.tsx`
- Modify: `apps/web/src/features/users/UsersScreen.test.tsx`

**Interfaces:**
- Consumes: `Table`, `Badge`, `Button`, `Input`, `Card` (Fase 1 + Tareas 13, 18).

Estado actual confirmado: formulario inline de creación (email + submit), aviso de contraseña temporal, lista plana de operadores con reset/desactivar.

- [ ] **Step 1: Confirmar baseline**

Run: `cd apps/web && npx vitest run src/features/users/UsersScreen.test.tsx`
Expected: PASS.

- [ ] **Step 2: Rediseñar**

Leer el archivo real primero. Formulario de creación con `Label`+`Input`+`Button` dentro de un `Card`; aviso de contraseña temporal en un `Card` con el valor en `font-mono` (mismo `<span className="font-mono">`); lista de operadores como `Table` (columnas: email, estado activo/inactivo como `Badge`, TOTP habilitado, acciones) — sin tocar `useQuery`/`createMutation`/`deactivateMutation`/`resetPasswordMutation`.

- [ ] **Step 3: Verificación de tres capas**

1. `git diff apps/web/src/features/users/UsersScreen.tsx` — confirmar que las 3 mutations y la query no cambiaron.
2. Run: `npx vitest run src/features/users/UsersScreen.test.tsx` — Expected: PASS.
3. Visual: checkpoint de la Tarea 27.

- [ ] **Step 4: Regresión + commit**

```bash
git add apps/web/src/features/users/UsersScreen.tsx
git commit -m "feat: redesign UsersScreen with Table/Card/Input"
```

---

### Task 20: `SupportChannelsScreen` (introduce `Select`)

**Files:**
- Create: `apps/web/src/shared/components/ui/select.tsx`
- Create: `apps/web/src/shared/components/ui/select.test.tsx`
- Modify: `apps/web/src/features/support/SupportChannelsScreen.tsx`
- Modify: `apps/web/src/features/support/SupportChannelsScreen.test.tsx`
- Modify: `apps/web/package.json` (`@radix-ui/react-select`)

**Interfaces:**
- Produce: `Select`, `SelectTrigger`, `SelectValue`, `SelectContent`, `SelectItem` (wrapper de `@radix-ui/react-select`).
- Consumes: `Table`, `Badge`, `Button`, `Input`, `Label` (Fase 1 + Tareas 13, 18).

Estado actual confirmado: lista plana de canales con activar/desactivar/eliminar, formulario con `<select>` de tipo + `<input>` de handle.

- [ ] **Step 1: Instalar dependencia**

```bash
cd apps/web && npm install @radix-ui/react-select
```

- [ ] **Step 2: Test que falla — `Select`**

`apps/web/src/shared/components/ui/select.test.tsx`:
```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";

describe("Select", () => {
  it("permite elegir una opción y dispara onValueChange", async () => {
    const onValueChange = vi.fn();
    const user = userEvent.setup();
    render(
      <Select onValueChange={onValueChange}>
        <SelectTrigger aria-label="tipo">
          <SelectValue placeholder="Elige" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="WHATSAPP">WhatsApp</SelectItem>
          <SelectItem value="TELEGRAM">Telegram</SelectItem>
        </SelectContent>
      </Select>,
    );
    await user.click(screen.getByLabelText("tipo"));
    await user.click(await screen.findByText("Telegram"));
    expect(onValueChange).toHaveBeenCalledWith("TELEGRAM");
  });
});
```

- [ ] **Step 3: Confirmar que falla**

Run: `npx vitest run src/shared/components/ui/select.test.tsx`
Expected: FAIL — `Cannot find module './select'`.

- [ ] **Step 4: Implementar `Select`**

`apps/web/src/shared/components/ui/select.tsx`:
```tsx
import { ComponentPropsWithoutRef, ElementRef, forwardRef } from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { cn } from "../../lib/utils";

export const Select = SelectPrimitive.Root;
export const SelectValue = SelectPrimitive.Value;

export const SelectTrigger = forwardRef<
  ElementRef<typeof SelectPrimitive.Trigger>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Trigger
    ref={ref}
    className={cn(
      "flex h-10 w-full items-center justify-between rounded-md border border-white/10 bg-surface-secondary px-3 py-2 text-sm text-text-primary focus:outline-none focus:ring-1 focus:ring-brand-primary",
      className,
    )}
    {...props}
  >
    {children}
    <SelectPrimitive.Icon>▾</SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
));
SelectTrigger.displayName = "SelectTrigger";

export const SelectContent = forwardRef<
  ElementRef<typeof SelectPrimitive.Content>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Portal>
    <SelectPrimitive.Content
      ref={ref}
      className={cn("z-50 overflow-hidden rounded-md border border-white/10 bg-surface-secondary text-text-primary shadow-md", className)}
      {...props}
    >
      <SelectPrimitive.Viewport className="p-1">{children}</SelectPrimitive.Viewport>
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
));
SelectContent.displayName = "SelectContent";

export const SelectItem = forwardRef<
  ElementRef<typeof SelectPrimitive.Item>,
  ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Item
    ref={ref}
    className={cn(
      "relative flex cursor-pointer select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-white/10",
      className,
    )}
    {...props}
  >
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
));
SelectItem.displayName = "SelectItem";
```

- [ ] **Step 5: Confirmar que pasa**

Run: `npx vitest run src/shared/components/ui/select.test.tsx`
Expected: PASS.

- [ ] **Step 6: Confirmar baseline de `SupportChannelsScreen`**

Run: `npx vitest run src/features/support/SupportChannelsScreen.test.tsx`
Expected: PASS.

- [ ] **Step 7: Rediseñar `SupportChannelsScreen`**

Leer el archivo real primero. `Table` para el listado (columnas: tipo+handle, estado activo como `Badge`, acciones activar/desactivar/eliminar como `Button variant="secondary" size="sm"`), formulario con `Select` (reemplazando el `<select id="type">`, con `onValueChange={setType}` en vez de `onChange`) + `Label`+`Input` para `handle` — sin tocar `useQuery`/las 4 mutations/`handleCreate`/`handleDelete`.

**Nota de comportamiento a preservar exactamente**: `Select` de Radix usa `onValueChange(value: string)`, no un evento `onChange` como el `<select>` nativo — el `setType(value as SupportChannelType)` sigue siendo la misma función, solo cambia cómo se invoca (`onValueChange={(value) => setType(value as SupportChannelType)}` en vez de `onChange={(e) => setType(e.target.value as SupportChannelType)}`). Esto es un cambio de API del componente visual, no de la lógica de negocio que envuelve — el estado `type` sigue siendo el mismo `useState<SupportChannelType>`.

- [ ] **Step 8: Verificación de tres capas**

1. `git diff apps/web/src/features/support/SupportChannelsScreen.tsx` — confirmar que las 4 mutations y `useQuery` no cambiaron, y que el único ajuste de "API" es la forma de invocar `setType` (documentada arriba).
2. Run: `npx vitest run src/features/support/SupportChannelsScreen.test.tsx` — Expected: PASS (puede requerir ajustar la interacción del test de `fireEvent.change` sobre un `<select>` nativo a `userEvent.click`+`userEvent.click` sobre el `Select` de Radix — esto es un cambio de *cómo se simula la interacción en el test*, no de qué se afirma).
3. Visual: checkpoint de la Tarea 27.

- [ ] **Step 9: Regresión + commit**

```bash
git add apps/web/package.json apps/web/package-lock.json apps/web/src/shared/components/ui/select.tsx apps/web/src/shared/components/ui/select.test.tsx apps/web/src/features/support/SupportChannelsScreen.tsx
git commit -m "feat: add Select primitive, redesign SupportChannelsScreen"
```

---

### Task 21: `OrdersListScreen`

**Files:**
- Modify: `apps/web/src/features/campaigns/OrdersListScreen.tsx`
- Modify: `apps/web/src/features/campaigns/OrdersListScreen.test.tsx`

**Interfaces:**
- Consumes: `Table`, `Badge`, `Button` (Fase 1 + Tarea 18).

Estado actual confirmado: lista plana de órdenes por evento con estado, whatsapp, cancelar si `RESERVADA`.

- [ ] **Step 1: Confirmar baseline**

Run: `cd apps/web && npx vitest run src/features/campaigns/OrdersListScreen.test.tsx`
Expected: PASS.

- [ ] **Step 2: Rediseñar**

Leer el archivo real primero. `Table` con columnas: nombre público, whatsapp, estado (`Badge`, variante por estado: `success` para `APROBADA`, `warning` para `PAGO_EN_VERIFICACION`/`REQUIERE_REVISION`, `danger` para `RECHAZADA`/`EXPIRADA`/`CANCELADA`, `neutral` para `RESERVADA`), expiración si aplica, botón cancelar condicional — sin tocar `useQuery`/`cancelOrderMutation`/`handleCancel`.

- [ ] **Step 3: Verificación de tres capas + regresión + commit**

1. `git diff` — solo JSX/imports.
2. Run: `npx vitest run src/features/campaigns/OrdersListScreen.test.tsx` — Expected: PASS.
3. Visual: checkpoint de la Tarea 27.

```bash
git add apps/web/src/features/campaigns/OrdersListScreen.tsx
git commit -m "feat: redesign OrdersListScreen with Table/Badge"
```

---

### Task 22: `PaymentsReviewScreen`

**Files:**
- Modify: `apps/web/src/features/campaigns/PaymentsReviewScreen.tsx`
- Modify: `apps/web/src/features/campaigns/PaymentsReviewScreen.test.tsx`
- Create: `apps/web/src/shared/components/ui/textarea.tsx`
- Create: `apps/web/src/shared/components/ui/textarea.test.tsx`

**Interfaces:**
- Produce: `Textarea` (wrapper simple de `<textarea>`, sin dependencia Radix).
- Consumes: `Card`, `Badge`, `Button` (Fase 1 + Tarea 18).

Estado actual confirmado: 3 secciones (requiere revisión / recientemente rechazadas / pendientes de verificación estancadas), cada fila con datos de pago, `<textarea>` de nota, botones aprobar/rechazar. **Nota de clasificación**: a diferencia de los demás listados, aquí cada fila tiene contenido rico editable (textarea + 2 acciones) — se usa `Card` por fila dentro de cada sección, no `Table` (una fila de `Table` no acomoda bien un `<textarea>` multilínea).

- [ ] **Step 1: Test que falla — `Textarea`**

`apps/web/src/shared/components/ui/textarea.test.tsx`:
```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Textarea } from "./textarea";

describe("Textarea", () => {
  it("renderiza un <textarea> real que acepta value/onChange", () => {
    const onChange = vi.fn();
    render(<Textarea aria-label="nota" value="texto" onChange={onChange} />);
    const textarea = screen.getByLabelText("nota") as HTMLTextAreaElement;
    expect(textarea.value).toBe("texto");
    expect(textarea.tagName).toBe("TEXTAREA");
  });
});
```

- [ ] **Step 2: Confirmar que falla**

Run: `cd apps/web && npx vitest run src/shared/components/ui/textarea.test.tsx`
Expected: FAIL — `Cannot find module './textarea'`.

- [ ] **Step 3: Implementar `Textarea`**

`apps/web/src/shared/components/ui/textarea.tsx`:
```tsx
import { TextareaHTMLAttributes, forwardRef } from "react";
import { cn } from "../../lib/utils";

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        "flex min-h-[80px] w-full rounded-md border border-white/10 bg-surface-secondary px-3 py-2 text-sm text-text-primary placeholder:text-text-secondary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand-primary",
        className,
      )}
      {...props}
    />
  ),
);
Textarea.displayName = "Textarea";
```

- [ ] **Step 4: Confirmar que pasa**

Run: `npx vitest run src/shared/components/ui/textarea.test.tsx`
Expected: PASS.

- [ ] **Step 5: Confirmar baseline de `PaymentsReviewScreen`**

Run: `npx vitest run src/features/campaigns/PaymentsReviewScreen.test.tsx`
Expected: PASS.

- [ ] **Step 6: Rediseñar**

Leer el archivo real primero. Cada fila de `renderSection` pasa a un `Card`, el hash/monto en `font-mono` (dato técnico), `Textarea` reemplazando el `<textarea>` nativo, `Button` para aprobar/rechazar — sin tocar `useQuery`/`reviewMutation`/`handleApprove`/`handleReject`/`renderSection` como función (solo su JSX interno).

- [ ] **Step 7: Verificación de tres capas + regresión + commit**

1. `git diff` — confirmar `reviewMutation`/`handleApprove`/`handleReject` intactos.
2. Run: `npx vitest run src/features/campaigns/PaymentsReviewScreen.test.tsx` — Expected: PASS.
3. Visual: checkpoint de la Tarea 27.

```bash
git add apps/web/src/shared/components/ui/textarea.tsx apps/web/src/shared/components/ui/textarea.test.tsx apps/web/src/features/campaigns/PaymentsReviewScreen.tsx
git commit -m "feat: add Textarea primitive, redesign PaymentsReviewScreen with Card rows"
```

---

### Task 23: `CampaignDetailScreen`

**Files:**
- Modify: `apps/web/src/features/campaigns/CampaignDetailScreen.tsx`
- Modify: `apps/web/src/features/campaigns/CampaignDetailScreen.test.tsx`

**Interfaces:**
- Consumes: `Card`, `Badge`, `Button`, `Input`, `Label` (Fase 1 + Tarea 13).

**Atención especial**: este es el archivo admin más grande y con más lógica embebida (2 subcomponentes `EventDrawSection`/`PrizeDeliverySection`, cada uno con su propio modal de step-up, mutations de subida de archivo, formularios condicionales por estado). Es la pantalla con mayor riesgo de este bloque — dedicar especial cuidado al diff review (Step 3 de esta tarea) antes de commitear.

Leer `apps/web/src/features/campaigns/CampaignDetailScreen.tsx` y `.test.tsx` reales primero (contenido de referencia ya confirmado en este plan más arriba).

- [ ] **Step 1: Confirmar baseline**

Run: `cd apps/web && npx vitest run src/features/campaigns/CampaignDetailScreen.test.tsx`
Expected: PASS.

- [ ] **Step 2: Rediseñar**

Cambios de composición, preservando exactamente las 2 funciones de subcomponente (`EventDrawSection`, `PrizeDeliverySection`) y todos sus hooks/mutations/handlers internos:
- Header de campaña (nombre, estado como `Badge`, botones de transición de estado) dentro de un `Card`.
- Cada evento de la lista pasa a un `Card` (en vez de `<li>`), conteniendo el link al evento, estado (`Badge`), acciones, y el render de `<EventDrawSection>`/`<PrizeDeliverySection>` sin cambiar sus props (`campaignId`, `event`).
- Dentro de `EventDrawSection`: el formulario de registro manual usa `Label`+`Input`+`Button`; el modal de step-up (`fixed inset-0 flex items-center justify-center bg-black/50`) mantiene exactamente esa misma estructura de overlay, solo con `Label`+`Input`+`Button` dentro del `<form>` — el `onSubmit` del formulario y `recordManualMutation.mutate()` no cambian.
- Dentro de `PrizeDeliverySection`: mismo patrón — `Card`/`Badge` para cada ganador, `Label`+`Input` para el formulario de registro de entrega, mismo modal de step-up con `registerDeliveryMutation`.

- [ ] **Step 3: Verificación de tres capas (extra cuidado en este archivo)**

1. `git diff apps/web/src/features/campaigns/CampaignDetailScreen.tsx` completo — confirmar línea por línea que **ningún** `useState`/`useQuery`/`useMutation`/`useQueryClient`/handler cambió en `CampaignDetailScreen`, `EventDrawSection`, ni `PrizeDeliverySection` — solo el JSX de cada uno.
2. Run: `npx vitest run src/features/campaigns/CampaignDetailScreen.test.tsx` — Expected: PASS.
3. Visual: checkpoint de la Tarea 27 (verificar especialmente el flujo de step-up modal y el registro de resultado manual, si hay datos de prueba disponibles).

- [ ] **Step 4: Regresión + commit**

```bash
git add apps/web/src/features/campaigns/CampaignDetailScreen.tsx
git commit -m "feat: redesign CampaignDetailScreen with Card/Badge, preserve step-up flows exactly"
```

---

### Task 24: `CampaignFormScreen`

**Files:**
- Modify: `apps/web/src/features/campaigns/CampaignFormScreen.tsx`
- Modify: `apps/web/src/features/campaigns/CampaignFormScreen.test.tsx`

**Interfaces:**
- Consumes: `Card`, `Button`, `Input`, `Label`, `Select` (Fase 1 + Tareas 13, 20). Introduce `Textarea` ya construido en la Tarea 22 (o constrúyelo aquí si esta tarea se ejecuta antes por reordenamiento — confirmar cuál de las dos tareas corrió primero antes de duplicar el componente).

Estado actual confirmado: formulario name/description(textarea)/currency(select)/rules(textarea)/image(file), botón submit con 3 estados de texto.

- [ ] **Step 1: Confirmar baseline**

Run: `cd apps/web && npx vitest run src/features/campaigns/CampaignFormScreen.test.tsx`
Expected: PASS.

- [ ] **Step 2: Rediseñar**

Leer el archivo real primero. Formulario dentro de un `Card`, cada campo con `Label`+`Input`/`Textarea`, `currency` con `Select` (mismo cambio de API `onValueChange` en vez de `onChange` documentado en la Tarea 20, aplicado aquí a `setCurrency`), el input de imagen se mantiene como `<input type="file">` nativo (sin componente de dropzone) — sin tocar `campaignQuery`/`saveMutation`/`uploadImageMutation`/`handleSubmit`.

- [ ] **Step 3: Verificación de tres capas + regresión + commit**

1. `git diff` — confirmar las 2 mutations y `handleSubmit` intactos.
2. Run: `npx vitest run src/features/campaigns/CampaignFormScreen.test.tsx` — Expected: PASS.
3. Visual: checkpoint de la Tarea 27.

```bash
git add apps/web/src/features/campaigns/CampaignFormScreen.tsx
git commit -m "feat: redesign CampaignFormScreen with Card/Input/Select"
```

---

### Task 25: `EventFormScreen`

**Files:**
- Modify: `apps/web/src/features/campaigns/EventFormScreen.tsx`
- Modify: `apps/web/src/features/campaigns/EventFormScreen.test.tsx`

**Interfaces:**
- Consumes: `Card`, `Button`, `Input`, `Label`, `Select` (Fase 1 + Tareas 13, 20).

Estado actual confirmado: el formulario más largo del proyecto (name/prizeDescription/eventDate+eventTime separados por el bug de foco ya documentado/selectionMethod/lotteryName condicional/digitCount/numberPrice/salesCutoffMinutes/maxBuyersPerNumber con preset+custom), más una sección de historial de wallets con su propio modal de step-up.

- [ ] **Step 1: Confirmar baseline**

Run: `cd apps/web && npx vitest run src/features/campaigns/EventFormScreen.test.tsx`
Expected: PASS.

- [ ] **Step 2: Rediseñar**

Leer el archivo real primero. Mismo patrón que la Tarea 24, aplicado a un formulario más largo, dentro de un `Card`. **Preservar exactamente**: los inputs `type="date"`/`type="time"` separados (el comentario del código explica por qué — no combinarlos en un solo campo), el flujo `maxBuyersPreset`/`customMaxBuyers`, la sección de wallets con su modal de step-up (mismo patrón que `CampaignDetailScreen`, Tarea 23) — ningún `useState`/`useQuery`/`useMutation`/`useEffect`/handler cambia.

- [ ] **Step 3: Verificación de tres capas (extra cuidado, es un formulario largo)**

1. `git diff apps/web/src/features/campaigns/EventFormScreen.tsx` completo — confirmar los ~15 `useState` y las 2 mutations intactos, especialmente el `useEffect` que precarga el formulario en modo edición.
2. Run: `npx vitest run src/features/campaigns/EventFormScreen.test.tsx` — Expected: PASS.
3. Visual: checkpoint de la Tarea 27.

- [ ] **Step 4: Regresión + commit**

```bash
git add apps/web/src/features/campaigns/EventFormScreen.tsx
git commit -m "feat: redesign EventFormScreen with Card/Input/Select, preserve date/time split and wallet step-up flow"
```

---

### Task 26: Pantallas de `features/auth` (agrupadas: `LoginScreen`, `ChangePasswordScreen`, `EnrollTotpScreen`, `VerifyTotpScreen`, `BackupCodesReveal`)

**Files:**
- Modify: `apps/web/src/features/auth/screens/LoginScreen.tsx`
- Modify: `apps/web/src/features/auth/screens/LoginScreen.test.tsx`
- Modify: `apps/web/src/features/auth/screens/ChangePasswordScreen.tsx`
- Modify: `apps/web/src/features/auth/screens/ChangePasswordScreen.test.tsx`
- Modify: `apps/web/src/features/auth/screens/EnrollTotpScreen.tsx`
- Modify: `apps/web/src/features/auth/screens/EnrollTotpScreen.test.tsx`
- Modify: `apps/web/src/features/auth/screens/VerifyTotpScreen.tsx`
- Modify: `apps/web/src/features/auth/screens/VerifyTotpScreen.test.tsx`
- Modify: `apps/web/src/features/auth/screens/BackupCodesReveal.tsx`
- Modify: `apps/web/src/features/auth/screens/BackupCodesReveal.test.tsx`

**Interfaces:**
- Consumes: `Card`, `Button`, `Input`, `Label` (Fase 1 + Tarea 13).

**Nota de alcance (confirmada explícitamente por el usuario)**: estas 5 pantallas están en alcance con el mismo tratamiento de primitivos que el resto de admin — `Card`/`Button`/`Input`/`Label` — la única diferencia es que mantienen su estructura standalone centrada (`<main className="flex min-h-screen items-center justify-center bg-surface px-4">`), sin el envoltorio `AppShell`, porque el usuario todavía no tiene sesión iniciada en ninguna de ellas. Esto es correcto y no cambia en esta tarea. Se agrupan en una sola tarea porque las 5 comparten el mismo patrón estructural pequeño (confirmado en `LoginScreen.tsx` y `ChangePasswordScreen.tsx`, ya leídos íntegros para este plan) — leer cada una de las 3 restantes (`EnrollTotpScreen`, `VerifyTotpScreen`, `BackupCodesReveal`) real antes de tocarla, ya que no se leyeron en detalle para este plan.

Patrón de transformación (idéntico para las 5, confirmado con `LoginScreen`/`ChangePasswordScreen`): el `<form className="w-full max-w-sm rounded-card bg-surface-secondary p-8">` pasa a ser un `Card` (mismo ancho máximo, mismo padding vía `CardContent`), cada `<label>+<input>` pasa a `Label`+`Input` con los mismos `id`/`type`/`value`/`onChange`/`required`/`minLength`, el botón de submit usa `Button` con el mismo `disabled`/texto condicional.

- [ ] **Step 1: Confirmar baseline de las 5**

Run: `cd apps/web && npx vitest run src/features/auth/screens/LoginScreen.test.tsx src/features/auth/screens/ChangePasswordScreen.test.tsx src/features/auth/screens/EnrollTotpScreen.test.tsx src/features/auth/screens/VerifyTotpScreen.test.tsx src/features/auth/screens/BackupCodesReveal.test.tsx`
Expected: PASS (todas).

- [ ] **Step 2: Rediseñar `LoginScreen`**

Ejemplo concreto (las otras 4 siguen el mismo patrón sobre sus propios campos):
```tsx
  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4">
      <Card className="w-full max-w-sm">
        <CardContent className="p-8">
          <form onSubmit={handleSubmit}>
            <h1 className="mb-6 bg-brand-gradient bg-clip-text text-2xl font-bold text-transparent">
              {copy.login.title}
            </h1>
            <Label htmlFor="email">{copy.login.emailLabel}</Label>
            <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mb-4" required />
            <Label htmlFor="password">{copy.login.passwordLabel}</Label>
            <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="mb-4" required />
            {mutation.isError && <p className="mb-4 text-sm text-danger">{copy.login.invalidCredentials}</p>}
            <Button type="submit" disabled={mutation.isPending} className="w-full">
              {mutation.isPending ? copy.login.submitting : copy.login.submit}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
```

Sin tocar `useMutation`/`handleSubmit`/`useAuth`.

- [ ] **Step 3: Confirmar que `LoginScreen` sigue en verde**

Run: `npx vitest run src/features/auth/screens/LoginScreen.test.tsx`
Expected: PASS.

- [ ] **Step 4: Rediseñar `ChangePasswordScreen`**

Mismo patrón sobre sus campos (`newPassword`, `confirmPassword`), preservando `mismatchError`/`mutation`/`handleSubmit` sin cambios.

- [ ] **Step 5: Confirmar que `ChangePasswordScreen` sigue en verde**

Run: `npx vitest run src/features/auth/screens/ChangePasswordScreen.test.tsx`
Expected: PASS.

- [ ] **Step 6: Leer, rediseñar y confirmar `EnrollTotpScreen`**

Leer el archivo real primero (no confirmado en este plan). Aplicar el mismo patrón estructural (`Card` reemplazando el contenedor `rounded-card bg-surface-secondary`, `Label`+`Input`+`Button` sobre sus campos reales) sin tocar ningún hook/mutation/handler.

Run: `npx vitest run src/features/auth/screens/EnrollTotpScreen.test.tsx`
Expected: PASS.

- [ ] **Step 7: Leer, rediseñar y confirmar `VerifyTotpScreen`**

Mismo procedimiento que el Step 6.

Run: `npx vitest run src/features/auth/screens/VerifyTotpScreen.test.tsx`
Expected: PASS.

- [ ] **Step 8: Leer, rediseñar y confirmar `BackupCodesReveal`**

Mismo procedimiento que el Step 6 (esta pantalla probablemente no tiene formulario, solo muestra códigos — si es así, usar `Card` para el contenedor y `font-mono` para los códigos, sin introducir `Input`/`Label` si no hay campos editables).

Run: `npx vitest run src/features/auth/screens/BackupCodesReveal.test.tsx`
Expected: PASS.

- [ ] **Step 9: Verificación de tres capas (las 5 pantallas)**

1. `git diff` de los 5 archivos `.tsx` — confirmar que ningún hook/mutation/handler cambió en ninguna, solo JSX.
2. Run: `npx vitest run src/features/auth/screens` — Expected: PASS (las 5).
3. Visual: checkpoint de la Tarea 27.

- [ ] **Step 10: Regresión completa de frontend + commit**

Run: `npx vitest run` — Expected: PASS.

```bash
git add apps/web/src/features/auth/screens
git commit -m "feat: redesign auth standalone screens (Login, ChangePassword, EnrollTotp, VerifyTotp, BackupCodesReveal) with Card/Input/Label"
```

---

## FASE 6 — Cierre del módulo

### Task 27: Regresión final + verificación de excepciones + checkpoint visual — bloque Admin y cierre general

**Files:** ninguno (solo verificación).

- [ ] **Step 1: Regresión completa de todo el proyecto**

Run:
```bash
cd apps/api && set -a && source ../../.env && set +a && npx jest --runInBand && npx jest --config ./test/jest-e2e.json --runInBand
cd ../../apps/web && npx vitest run
```
Expected: PASS en los 3.

- [ ] **Step 2: Confirmar que las 2 excepciones son las ÚNICAS piezas no-visuales del módulo**

Run: `git diff --stat <commit-antes-de-Tarea-1>..HEAD -- apps/api/src apps/web/src`

Sobre el diff de `apps/api/src`: debe mostrar **únicamente** `apps/api/src/modules/public-winners/**` y la línea de registro en `apps/api/src/app.module.ts` — ningún otro archivo de backend tocado.

Sobre el diff de `apps/web/src`: cada archivo listado debe corresponder a una de las tareas de este plan (fundación `shared/components/ui/*`, `shared/lib/utils.ts`, `app/RootScreen.tsx`, `features/landing/**`, las 5 pantallas públicas + `PublicShell`, `AppShell`, `DashboardPlaceholderScreen`, las pantallas admin/auth de las Tareas 18-26, `AppRouter.tsx`, `copy.ts`, `package.json`). Si aparece cualquier archivo fuera de esta lista, detener y revisar antes de cerrar el módulo.

- [ ] **Step 3: Checkpoint visual manual — bloque Admin (obligatorio, spec §9.3)**

Con el stack corriendo y una sesión de Super Admin real iniciada, navegar por: `/admin` (dashboard), `/campaigns` (listado, `Table`), `/campaigns/new` (formulario), `/campaigns/:id` (detalle, incluyendo si hay datos de prueba el flujo de step-up de sorteo/entrega de premio), `/users`, `/support-channels` (confirmar el nuevo `Select` funciona), `/pagos/revision`, y con una sesión de Operador confirmar que los links restringidos a Super Admin no aparecen. Confirmar visualmente: nav de `AppShell` consistente en todas, `Table` legible, `Badge` de estado coherente entre pantallas, ningún modal de step-up roto.

- [ ] **Step 4: Checkpoint visual final — las 3 capas juntas**

Repetir brevemente, en una sola pasada de navegador: Landing (`/`) → Catálogo público → Campaña → Evento → Auditoría → (sesión admin) Dashboard → un listado → un formulario. Confirmar que el lenguaje visual se siente como un solo sistema coherente de principio a fin, fiel a la Guía V1.0 (sin sombras exageradas, sin brillos, sin neón, sin efectos tipo casino).

- [ ] **Step 5: Limpiar cualquier dato de prueba temporal usado en los Steps 3-4**

Mismo criterio ya aplicado en los cierres de Módulos 6 y 7 — eliminar en el orden correcto de FKs, verificando con consultas frescas que las filas realmente desaparecieron.

- [ ] **Step 6: Confirmar el conteo final de tests y reportar**

Run: `cd apps/api && set -a && source ../../.env && set +a && npx jest --runInBand 2>&1 | tail -5 && npx jest --config ./test/jest-e2e.json --runInBand 2>&1 | tail -5`
Run: `cd apps/web && npx vitest run 2>&1 | tail -5`

Reportar al usuario los 3 conteos finales (unit+integración backend, e2e backend, frontend) junto con la confirmación de los Steps 2-4, como cierre formal del Módulo 8.

---

## Autorrevisión del plan

**Cobertura del spec**: los 11 puntos de "Decisiones registradas" del spec están cubiertos — fundación con `cssVariables:false` y sin duplicar tokens (Fase 1), lenguaje visual flat premium + excepción técnica en `EventAuditScreen` (Tarea 15), landing en `"/"` vía `RootScreen` con dashboard movido a `/admin` (Tarea 6), admin con shell rediseñado + reemplazo sistemático (Tareas 16-26), secuenciación de fundación mínima + componentes por capa (`Accordion` en Tarea 9, `Input`/`Label`/`Separator` en Tarea 13, `Table` en Tarea 18, `Select` en Tarea 20, `Textarea` en Tarea 22 — cada uno introducido exactamente al llegar a la pantalla que lo necesita por primera vez, nunca antes), endpoint `public-winners` aislado y de solo lectura (Tareas 4-5), placeholders de ganadores descartados (Tarea 8 usa datos reales desde el principio). Los 7 bloques de la landing (spec §6) están cubiertos en las Tareas 7-9. La verificación de tres capas (spec §9) está presente en el checklist de cada una de las 27 tareas.

**Escaneo de placeholders**: sin `TBD`/`TODO`. Las tareas de pantallas ya existentes (10-26) no incluyen el código JSX final completo porque no es predecible sin leer el archivo real en el momento de ejecución — en su lugar, cada una da: el estado actual confirmado (leído durante la escritura de este plan para 9 de las 11 pantallas admin/auth — `UsersScreen`, `SupportChannelsScreen`, `OrdersListScreen`, `PaymentsReviewScreen`, `CampaignDetailScreen`, `CampaignFormScreen`, `EventFormScreen`, `LoginScreen`, `ChangePasswordScreen`, más las 5 públicas y `AppShell`/`DashboardPlaceholderScreen` — 17 de 19 pantallas totales leídas íntegras), el patrón exacto de transformación con fragmentos de código reales tomados de esas lecturas, la lista explícita de qué hooks/mutations/handlers NO deben cambiar, y la instrucción de releer el archivo real antes de escribir (para las 2 pantallas no leídas — `EnrollTotpScreen`, `VerifyTotpScreen` — y `BackupCodesReveal`, agrupadas en la Tarea 26 con instrucción explícita de lectura antes de tocarlas). Esto sigue el mismo criterio ya usado y aprobado en los planes de Módulos 6 y 7: código completo donde es predecible, instrucciones de lectura real donde no lo es.

**Consistencia de tipos**: `RecentWinner` (Tarea 4) se usa sin cambios en `PrismaRecentWinnersRepository` (Tarea 4) y se mapea a `RecentWinnerResponse` en `ListRecentWinnersUseCase` (Tarea 5) sin discrepancias de nombres de campo. La interfaz `RecentWinner`/`ActiveCampaignSummary` del frontend (Tarea 8) coincide campo por campo con `RecentWinnerResponse` del backend (Tarea 5). `ButtonProps`/`BadgeProps` (Tarea 1, 3) se consumen sin cambios de firma en todas las tareas posteriores que usan `Button`/`Badge`.

**Right-sizing (documentado explícitamente, como se pidió)**: 27 tareas totales para un módulo que cubre fundación + 2 excepciones + landing de 7 bloques + 5 pantallas públicas + 14 pantallas admin/auth (~20 archivos de pantalla en total). Se agrupó en una sola tarea (Tarea 26) únicamente el conjunto de 5 pantallas de `features/auth` — las más pequeñas y estructuralmente idénticas del proyecto (confirmado comparando `LoginScreen` y `ChangePasswordScreen` íntegros: mismo contenedor centrado, 1-3 campos, mismo patrón de botón) — porque agruparlas no reduce la capacidad de un revisor de rechazar una y aprobar otra (cada Step de esa tarea tiene su propio ciclo rojo-verde y su propia verificación), pero sí reduce el overhead de 5 tareas casi idénticas a 1. El resto de pantallas (listados admin, `CampaignDetailScreen`, `EventFormScreen`, cada pantalla pública) se mantuvo como una tarea por pantalla porque son estructuralmente distintas entre sí (columnas distintas, campos distintos, riesgo distinto — `CampaignDetailScreen` y `EventFormScreen` en particular están marcadas con "atención especial" por su tamaño y por embeber flujos de step-up), y un revisor sí podría razonablemente aprobar una y rechazar otra.

**Plan complete and saved to `docs/superpowers/plans/2026-07-31-modulo-8-landing-rediseno-visual.md`. Two execution options:**

**1. Subagent-Driven (recommended)** - I dispatch a fresh subagent per task, review between tasks, fast iteration

**2. Inline Execution** - Execute tasks in this session using executing-plans, batch execution with checkpoints

**Which approach?**
