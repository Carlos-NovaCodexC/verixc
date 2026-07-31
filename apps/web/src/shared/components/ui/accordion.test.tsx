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

    expect(screen.queryByText("Una plataforma verificable.")).not.toBeInTheDocument();
    await user.click(screen.getByText("¿Qué es VERIXC?"));
    expect(screen.getByText("Una plataforma verificable.")).toBeVisible();
  });
});
