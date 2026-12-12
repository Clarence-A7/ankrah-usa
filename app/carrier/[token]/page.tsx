import { CarrierLinkClient } from "./CarrierLinkClient";

// Public, token-authed route (middleware guards only / and /dashboard). Must be
// dynamic: it reads the run cookie and live dispatch state on every request.
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Ankrah F&L — Pickup run",
  robots: { index: false, follow: false },
};

// Mobile-first: scale to the device, theme the browser chrome, and opt into
// viewport-fit: cover so the page's env(safe-area-inset-*) padding takes effect
// on notched phones.
export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#2e63af",
  viewportFit: "cover" as const,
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
