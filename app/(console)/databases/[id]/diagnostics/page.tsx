import { useParams } from "react-router";

import { DatabaseDiagnosticsPage } from "@/components/db-diagnostics/db-diagnostics-page";

export default function DatabaseDiagnosticsRoutePage() {
  const { id = "" } = useParams<{ id: string }>();
  return <DatabaseDiagnosticsPage key={id} />;
}
