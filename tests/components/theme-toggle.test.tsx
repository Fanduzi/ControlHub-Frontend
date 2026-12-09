import { IntlProvider } from "use-intl";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ThemeToggle } from "@/components/settings/theme-toggle";
import messages from "@/messages/en.json";

const setTheme = vi.fn();

vi.mock("next-themes", () => ({
  useTheme: () => ({
    theme: "system",
    setTheme,
  }),
  ThemeProvider: ({ children }: { children: React.ReactNode }) => children,
}));

describe("ThemeToggle", () => {
  it("renders a theme toggle button", () => {
    render(
      <IntlProvider locale="en" messages={messages}>
        <ThemeToggle />
      </IntlProvider>,
    );

    expect(
      screen.getByRole("button", { name: "Theme: System" }),
    ).toBeInTheDocument();
  });

  it("cycles to next theme on click", async () => {
    const user = userEvent.setup();

    render(
      <IntlProvider locale="en" messages={messages}>
        <ThemeToggle />
      </IntlProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Theme: System" }));
    expect(setTheme).toHaveBeenCalledWith("light");
  });
});
