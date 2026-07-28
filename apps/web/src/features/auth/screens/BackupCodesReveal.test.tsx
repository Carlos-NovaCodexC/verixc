import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BackupCodesReveal } from "./BackupCodesReveal";

describe("BackupCodesReveal", () => {
  it("muestra los 10 códigos y llama a onAcknowledge al continuar", async () => {
    const codes = Array.from({ length: 10 }, (_, i) => `codigo-${i}`);
    const onAcknowledge = vi.fn();
    render(<BackupCodesReveal codes={codes} onAcknowledge={onAcknowledge} />);

    codes.forEach((code) => expect(screen.getByText(code)).toBeInTheDocument());

    await userEvent.click(screen.getByRole("button", { name: /ya guardé mis códigos/i }));
    expect(onAcknowledge).toHaveBeenCalled();
  });
});
