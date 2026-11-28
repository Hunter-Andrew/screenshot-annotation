import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createFakeBridge } from "../platform/fakeBridge";
import { DEFAULT_SAVED_COLORS } from "../shared/savedColors";
import { ResetColors } from "./ResetColors";

describe("Reset colors", () => {
  it("asks first, then puts back the default Saved colors", async () => {
    const bridge = createFakeBridge();
    await bridge.setSavedColors(["#123456"]);
    render(<ResetColors bridge={bridge} />);
    await userEvent.click(screen.getByRole("button", { name: "Reset colors" }));
    expect(bridge.savedColors).toEqual(["#123456"]);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(bridge.savedColors).toEqual(["#123456"]);
    await userEvent.click(screen.getByRole("button", { name: "Reset colors" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, reset colors" }));
    expect(bridge.savedColors).toEqual(DEFAULT_SAVED_COLORS);
    expect(await screen.findByRole("status")).toHaveTextContent("Colors reset.");
  });
});
