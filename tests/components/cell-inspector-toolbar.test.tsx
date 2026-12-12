import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { copyToClipboardMock } = vi.hoisted(() => ({
  copyToClipboardMock: vi.fn(),
}));

vi.mock("@/lib/clipboard", () => ({
  copyToClipboard: (...args: unknown[]) => copyToClipboardMock(...args),
}));

import { QueryResultCellViewer } from "@/components/query/query-result-cell-viewer";
import enMessages from "@/messages/en.json";

function renderViewer(ui: React.ReactElement) {
  return render(
    <IntlProvider locale="en" messages={enMessages}>
      {ui}
    </IntlProvider>,
  );
}

describe("QueryResultCellViewer structured inspector upgrades", () => {
  beforeEach(() => {
    copyToClipboardMock.mockReset();
    copyToClipboardMock.mockResolvedValue(true);
  });

  it("shows stats, structural hints, line-number gutter without altering textContent, match stepping, and pretty/minified JSON copy", async () => {
    const user = userEvent.setup();
    const jsonValue = '{"env":"prod","note":"prod cluster"}';

    renderViewer(
      <QueryResultCellViewer
        cell={{
          name: "metadata",
          value: jsonValue,
          copyAllowed: true,
          truncated: false,
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: "View value" }));

    expect(screen.getByTestId("result-cell-stats")).toHaveTextContent("36 B");
    expect(screen.getByTestId("result-cell-hint-json_object")).toBeInTheDocument();

    const pre = screen.getByTestId("result-cell-content");
    const formattedBeforeGutter = pre.textContent;

    await user.click(screen.getByTestId("result-cell-toggle-line-numbers"));
    expect(screen.getByTestId("result-cell-line-gutter")).toBeInTheDocument();
    expect(screen.getByTestId("result-cell-content").textContent).toBe(
      formattedBeforeGutter,
    );

    await user.click(screen.getByTestId("result-cell-toggle-word-wrap"));
    expect(screen.getByTestId("result-cell-toggle-word-wrap")).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    await user.type(screen.getByTestId("result-cell-search"), "prod");
    expect(screen.getByTestId("result-cell-match-count")).toHaveTextContent(
      "2 matches",
    );
    expect(screen.getByTestId("result-cell-match-position")).toHaveTextContent(
      "1 / 2",
    );
    await user.click(screen.getByTestId("result-cell-match-next"));
    expect(screen.getByTestId("result-cell-match-position")).toHaveTextContent(
      "2 / 2",
    );
    await user.click(screen.getByTestId("result-cell-match-prev"));
    expect(screen.getByTestId("result-cell-match-position")).toHaveTextContent(
      "1 / 2",
    );

    await user.click(screen.getByTestId("result-cell-copy-pretty"));
    expect(copyToClipboardMock).toHaveBeenLastCalledWith(
      '{\n  "env": "prod",\n  "note": "prod cluster"\n}',
    );

    await user.click(screen.getByTestId("result-cell-copy-minified"));
    expect(copyToClipboardMock).toHaveBeenLastCalledWith(
      '{"env":"prod","note":"prod cluster"}',
    );
  });

  it("disables Pretty/Minified copy and Pin Cell to Diff with explicit refusal notice when copyAllowed is false", async () => {
    const user = userEvent.setup();
    renderViewer(
      <QueryResultCellViewer
        cell={{
          name: "secret_json",
          value: '{"token":"masked"}',
          copyAllowed: false,
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: "View value" }));

    expect(screen.getByTestId("result-cell-disclosure-refusal")).toBeInTheDocument();
    expect(screen.getByTestId("result-cell-copy")).toBeDisabled();
    expect(screen.getByTestId("result-cell-copy-pretty")).toBeDisabled();
    expect(screen.getByTestId("result-cell-copy-minified")).toBeDisabled();
    expect(screen.getByTestId("result-cell-pin-diff")).toBeDisabled();
  });

  it("pins a cell ephemerally in memory and compares against another cell without touching web storage", async () => {
    const user = userEvent.setup();
    const localSet = vi.spyOn(Storage.prototype, "setItem");

    const onPinCell = vi.fn();
    const onClearPinnedCell = vi.fn();
    const { rerender } = renderViewer(
      <QueryResultCellViewer
        cell={{ name: "before", value: '{"v":1}', copyAllowed: true, truncated: false }}
        pinnedCell={{ name: "baseline", value: '{"v":0}' }}
        comparableCells={[
          { id: "1:0", label: "R2 · payload", name: "payload (R2)", value: '{"v":2}' },
        ]}
        onPinCell={onPinCell}
        onClearPinnedCell={onClearPinnedCell}
      />,
    );

    await user.click(screen.getByRole("button", { name: "View value" }));
    expect(screen.getByTestId("result-cell-pinned-badge")).toHaveTextContent(
      "Pinned: baseline",
    );

    await user.click(screen.getByTestId("result-cell-compare-pinned"));
    const diffView = screen.getByTestId("result-cell-diff-view");
    expect(diffView).toHaveTextContent('"v": 0');
    expect(diffView).toHaveTextContent('"v": 1');
    expect(localSet).not.toHaveBeenCalled();

    // Selecting a sibling cell from the in-dialog picker pins it for comparison
    await user.selectOptions(screen.getByTestId("result-cell-compare-select"), "1:0");
    expect(onPinCell).toHaveBeenCalledWith({ name: "payload (R2)", value: '{"v":2}' });

    // Closing the dialog clears controlled pinned state too
    await user.keyboard("{Escape}");
    expect(onClearPinnedCell).toHaveBeenCalled();

    // Truncated cell uniformly disables raw Copy, Pretty/Minified Copy, and Pin to Diff
    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <QueryResultCellViewer
          cell={{
            name: "trunc",
            value: '{"partial":true}',
            copyAllowed: true,
            truncated: true,
          }}
        />
      </IntlProvider>,
    );
    await user.click(screen.getByRole("button", { name: "View value" }));
    expect(screen.getByTestId("result-cell-truncated-refusal")).toBeInTheDocument();
    expect(screen.getByTestId("result-cell-copy")).toBeDisabled();
    expect(screen.getByTestId("result-cell-copy-pretty")).toBeDisabled();
    expect(screen.getByTestId("result-cell-copy-minified")).toBeDisabled();
    expect(screen.getByTestId("result-cell-pin-diff")).toBeDisabled();

    localSet.mockRestore();
  });

  it("fails closed when copyAllowed or truncated metadata is omitted", async () => {
    const user = userEvent.setup();
    const { rerender } = renderViewer(
      <QueryResultCellViewer cell={{ name: "unknown_policy", value: '{"a":1}' }} />,
    );

    await user.click(screen.getByRole("button", { name: "View value" }));
    expect(screen.getByTestId("result-cell-disclosure-refusal")).toBeInTheDocument();
    expect(screen.getByTestId("result-cell-copy")).toBeDisabled();
    expect(screen.getByTestId("result-cell-copy-pretty")).toBeDisabled();
    expect(screen.getByTestId("result-cell-copy-minified")).toBeDisabled();
    expect(screen.getByTestId("result-cell-pin-diff")).toBeDisabled();
    await user.click(screen.getByTestId("result-cell-mode-tree"));
    expect(
      screen
        .getAllByTestId("json-tree-copy-value")
        .every((btn) => (btn as HTMLButtonElement).disabled),
    ).toBe(true);
    await user.keyboard("{Escape}");

    // copyAllowed=true without explicit truncated=false still fails closed
    rerender(
      <IntlProvider locale="en" messages={enMessages}>
        <QueryResultCellViewer
          cell={{ name: "missing_truncated", value: '{"a":1}', copyAllowed: true }}
        />
      </IntlProvider>,
    );
    await user.click(screen.getByRole("button", { name: "View value" }));
    expect(screen.getByTestId("result-cell-truncated-refusal")).toBeInTheDocument();
    expect(screen.getByTestId("result-cell-copy")).toBeDisabled();
    expect(screen.getByTestId("result-cell-copy-pretty")).toBeDisabled();
    expect(screen.getByTestId("result-cell-copy-minified")).toBeDisabled();
    expect(screen.getByTestId("result-cell-pin-diff")).toBeDisabled();
    expect(copyToClipboardMock).not.toHaveBeenCalled();
  });
});
