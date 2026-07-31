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
