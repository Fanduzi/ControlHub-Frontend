# components/changes

Change Center UI mounted at `/changes` for ControlHub v1.3.0+.

## Modules

- `changes-page.tsx` — top-level Change Center view with 3 tabs (`Change Requests`, `Change Calendar`, `Freeze & Maintenance Windows`), KPI strip, filters, pagination, deep-link `?changeId=` support, and `ChangeCalendarGrid` integration.
- `change-badges.tsx` — status/risk/type/window badges, governance window active-state classification, UTC datetime helpers, and `mapChangesAndWindowsToCalendarItems`.
- `change-form-dialog.tsx` — Create & Edit Draft Change Request dialog.
- `change-detail-sheet.tsx` — right-side Change Request detail drawer with two-person separation-of-duties approval/rejection, Admin Emergency Freeze Override on start, completion outcomes, cancellation, and linked Incident click-through.
- `governance-windows-panel.tsx` — scoped `change_freeze` (`blockChanges=true, suppressAlerts=false`) and `maintenance_window` creation, filtering, and 1-click cancellation.
