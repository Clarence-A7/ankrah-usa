import { CarrierLinkClient } from "./CarrierLinkClient";

// Public, token-authed route (middleware guards only / and /dashboard). Must be
// dynamic: it reads the run cookie and live dispatch state on every request.
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Ankrah F&L — Pickup run",
  robots: { index: false, follow: false },
};

export default async function CarrierLinkPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ action?: string }>;
}) {
  const { token } = await params;
  const sp = await searchParams;
  return <CarrierLinkClient token={token} declineHint={sp.action === "decline"} />;
}
