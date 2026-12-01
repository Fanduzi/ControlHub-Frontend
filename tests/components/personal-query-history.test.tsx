import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { expect, it, vi } from "vitest";
import { PersonalQueryHistory } from "@/components/query/personal-query-history";
import en from "@/messages/en.json";
import { listOwnAIExecutions } from "@/services/query-executions";
import type { PersonalExecutionPage } from "@/types/query-execution";

vi.mock("@/services/query-executions", () => ({ listOwnAIExecutions: vi.fn() }));

it("keeps exact execution IDs and discards a late response for an earlier lookup", async () => {
  const read = vi.mocked(listOwnAIExecutions);
  let finishOld!: (page: PersonalExecutionPage) => void;
  read.mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }));
  read.mockResolvedValueOnce({ items: [] });
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <PersonalQueryHistory initialExecutionId="42" />
    </NextIntlClientProvider>,
  );
  const dialog = await screen.findByRole("dialog", { name: "My AI queries" });
  const controls = within(dialog);
  fireEvent.change(controls.getByLabelText("Execution ID"), { target: { value: "18446744073709551615" } });
  fireEvent.click(controls.getByRole("button", { name: "Find execution" }));
  await controls.findByText("No matching execution in your AI queries.");
  expect(read.mock.calls[0]?.[1].aborted).toBe(true);
  expect(read.mock.calls[1]?.[0]).toEqual({ executionId: "18446744073709551615" });
  await act(async () => {
    finishOld({ items: [{ executionId: "42", targetId: 1, targetName: "Old target", engine: "mysql", principal: "Fixture", status: "success", createdAt: "2026-01-01T00:00:00Z", rowCount: 1 }] });
  });
  expect(controls.queryByText("Old target")).not.toBeInTheDocument();
});
