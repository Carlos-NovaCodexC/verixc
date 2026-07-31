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
