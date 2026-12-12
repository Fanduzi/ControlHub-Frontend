import { useParams } from "react-router";

import { ChangeDetailView } from "@/components/changes/change-detail-page";

export default function ChangeDetailRoutePage() {
  const { id = "" } = useParams<{ id: string }>();
  return <ChangeDetailView key={id} />;
}
