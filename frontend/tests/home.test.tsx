import { afterEach, it, expect } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import App from "../src/app/App";
import "../src/i18n";
afterEach(cleanup);
it("validates text and URL modes and preserves input after rejection", async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole("button", { name: "Start investigation" }));
  expect(screen.getByRole("alert").textContent).toContain("Enter a message");
  await user.click(screen.getByRole("tab", { name: "Website URL" }));
  await user.type(screen.getByLabelText("Link to investigate"), "invalid");
  await user.click(screen.getByRole("button", { name: "Start investigation" }));
  expect(screen.getByRole("alert").textContent).toContain("HTTP");
  await user.click(screen.getByRole("tab", { name: "Message" }));
  await user.click(screen.getByLabelText("Message content"));
  await user.paste("fictional custom text");
  await user.click(screen.getByRole("button", { name: "Start investigation" }));
  expect(screen.getByRole("alert").textContent).toContain(
    "Real verification is unavailable",
  );
  expect(
    (screen.getByLabelText("Message content") as HTMLTextAreaElement).value,
  ).toBe("fictional custom text");
});
