import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IntlProvider } from "use-intl";
import { describe, expect, it, vi } from "vitest";

import { useResultDiffState } from "@/components/query/editor-shell/use-result-diff-state";
import { ResultDiffDialog } from "@/components/query/result-table/result-diff-dialog";
import type { ResultDiffSnapshot } from "@/lib/query-result-diff";
import { WorksheetSession, useWorksheetSessionVersion } from "@/lib/worksheet-session";
import enMessages from "@/messages/en.json";
import type { QueryResultColumn } from "@/types/query-execution";

function copyableCol(name: string): QueryResultColumn {
  return {
    name,
    databaseType: "varchar",
    nullable: true,
    displayMode: "raw_copy_allowed",
    copyAllowed: true,
  };
}

function maskedCol(name: string): QueryResultColumn {
  return {
    name,
    databaseType: "varchar",
    nullable: true,
    displayMode: "masked_no_copy",
    copyAllowed: false,
  };
}

describe("ResultDiffDialog", () => {
  it("excludes masked columns and truncated cells, filters differences only, and never writes to storage", async () => {
    const user = userEvent.setup();
    const localSet = vi.spyOn(Storage.prototype, "setItem");

    const baseline: ResultDiffSnapshot = {
      id: "snap-left",
      label: "Worksheet 1",
      columns: [
        copyableCol("id"),
        copyableCol("state"),
        maskedCol("customer_email"),
        copyableCol("blob"),
      ],
      rows: [
        [1, "open", "a***@corp.invalid", "abc"],
        [2, "open", "b***@corp.invalid", "truncated-left"],
      ],
      cellTruncated: [
        [false, false, false, false],
        [false, false, false, true],
      ],
    };

    const current: ResultDiffSnapshot = {
      id: "snap-right",
      label: "Worksheet 2",
      columns: [
        copyableCol("id"),
        copyableCol("state"),
        maskedCol("customer_email"),
        copyableCol("blob"),
      ],
      rows: [
        [1, "open", "z***@corp.invalid", "abc"],
        [2, "closed", "y***@corp.invalid", "full-right"],
        [3, "open", "c***@corp.invalid", "new"],
      ],
      cellTruncated: [
        [false, false, false, false],
        [false, false, false, false],
        [false, false, false, false],
      ],
    };

    render(
      <IntlProvider locale="en" messages={enMessages}>
        <ResultDiffDialog
          open
          onOpenChange={vi.fn()}
          currentSnapshot={current}
          pinnedSnapshot={baseline}
          otherSnapshots={[]}
        />
      </IntlProvider>,
    );

    const dialog = screen.getByTestId("result-diff-dialog");
    expect(within(dialog).getByTestId("result-diff-summary")).toHaveTextContent(
      "+ 1 added",
    );
    expect(within(dialog).getByTestId("result-diff-summary")).toHaveTextContent(
      "~ 1 modified",
    );
    expect(within(dialog).getByTestId("result-diff-summary")).toHaveTextContent(
      "= 1 unchanged",
    );
    expect(
      within(dialog).getByTestId("result-diff-exclusion-notice"),
    ).toBeInTheDocument();

    // Masked column MUST NOT appear in alignment key dropdown
    const alignmentSelect = within(dialog).getByTestId(
      "result-diff-alignment-select",
    );
    expect(alignmentSelect.textContent).toContain("Key column: id");
    expect(alignmentSelect.textContent).not.toContain("customer_email");

    // Masked and truncated cell values MUST NOT leak into the diff table
    const table = within(dialog).getByTestId("result-diff-table");
    expect(table.textContent).not.toContain("a***@corp.invalid");
    expect(table.textContent).not.toContain("truncated-left");
    expect(within(table).getAllByTestId("result-diff-excluded-cell").length).toBeGreaterThan(0);

    // Toggle "Differences only" hides the unchanged row
    const rowsBefore = table.querySelectorAll("tbody tr");
    expect(rowsBefore).toHaveLength(3);

    await user.click(within(dialog).getByTestId("result-diff-only-toggle"));
    const rowsAfter = table.querySelectorAll("tbody tr");
    expect(rowsAfter).toHaveLength(2);

    // Switch alignment to Key column: id
    await user.selectOptions(alignmentSelect, "id");
    expect(within(dialog).getByTestId("result-diff-summary")).toHaveTextContent(
      "+ 1 added",
    );
    expect(localSet).not.toHaveBeenCalled();

    localSet.mockRestore();
  });

  it("handles 80 rapid worksheet statement edits without triggering React #185 nested update loops", () => {
    const session = new WorksheetSession({ initialTargetId: 7 });
    function Harness() {
      useWorksheetSessionVersion(session);
      const diff = useResultDiffState(session.list, session.active);
      return <div data-testid="harness-sql">{session.active.statement}:{String(Boolean(diff))}</div>;
    }

    render(<Harness />);
    const sql = "SELECT id, status, total_cents FROM orders WHERE status = 'paid' ORDER BY id DESC LIMIT 20;";
    act(() => {
      for (let i = 1; i <= sql.length; i++) {
        session.editStatement(sql.slice(0, i));
      }
    });
    expect(screen.getByTestId("harness-sql")).toHaveTextContent(`${sql}:false`);
  });
});
