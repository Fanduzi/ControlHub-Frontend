import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useTranslations } from "use-intl";
import { describe, expect, it } from "vitest";

import {
  LocaleProvider,
  loadLocaleMessages,
  useAppLocale,
} from "@/components/providers/locale-provider";

function LocaleProbe() {
  const { locale, setLocale } = useAppLocale();
  const t = useTranslations("common");
  return (
    <div>
      <span data-testid="active-locale">{locale}</span>
      <span data-testid="translated-close">{t("close")}</span>
      <button type="button" onClick={() => setLocale("en")}>
        switch-en
      </button>
      <button type="button" onClick={() => setLocale("zh-CN")}>
        switch-zh
      </button>
    </div>
  );
}

describe("LocaleProvider dynamic message loading", () => {
  it("renders initialMessages synchronously and dynamically switches locales", async () => {
    const zhMessages = await loadLocaleMessages("zh-CN");
    render(
      <LocaleProvider initialLocale="zh-CN" initialMessages={zhMessages}>
        <LocaleProbe />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("active-locale")).toHaveTextContent("zh-CN");
    expect(screen.getByTestId("translated-close")).toHaveTextContent("关闭");

    fireEvent.click(screen.getByText("switch-en"));
    await waitFor(() => {
      expect(screen.getByTestId("active-locale")).toHaveTextContent("en");
      expect(screen.getByTestId("translated-close")).toHaveTextContent("Close");
    });

    fireEvent.click(screen.getByText("switch-zh"));
    await waitFor(() => {
      expect(screen.getByTestId("active-locale")).toHaveTextContent("zh-CN");
      expect(screen.getByTestId("translated-close")).toHaveTextContent("关闭");
    });
  });
});
