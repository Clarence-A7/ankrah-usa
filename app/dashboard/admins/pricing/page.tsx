import { redirect } from "next/navigation";
import { getSession } from "@/app/lib/session";
import PricingClient from "./PricingClient";

// Server gate: Pricing is part of the Finance block, which is super-admin only.
// Zone (origin) admins are scoped to shipment operations and must not reach the
// rate manager — not via the nav (hidden) and not by typing the URL (this
// redirect). The client UI lives in PricingClient.
export default async function PricingPage() {
  const session = await getSession();

  if (!session?.userId) {
    redirect("/login");
  }
  if (session.role !== "super_admin") {
    redirect("/unauthorized");
  }

  return <PricingClient />;
}
