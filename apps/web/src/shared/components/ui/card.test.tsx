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
