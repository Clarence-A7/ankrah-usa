import { redirect } from "next/navigation";
import { getSession } from "@/app/lib/session";
import {
  listFlaggedShipments,
  listPendingIdChecks,
} from "@/app/actions/compliance";
import ComplianceClient from "./ComplianceClient";

// Always reflect the latest screening/attestation state.
export const dynamic = "force-dynamic";

export default async function CompliancePage() {
  const session = await getSession();
  if (!session?.userId) {
    redirect("/login");
  }
  if (session.role !== "super_admin" && session.role !== "origin_admin") {
    redirect("/unauthorized");
  }

  const [flagged, idChecks] = await Promise.all([
    listFlaggedShipments(),
    listPendingIdChecks(),
  ]);

  return <ComplianceClient flagged={flagged} idChecks={idChecks} />;
}
