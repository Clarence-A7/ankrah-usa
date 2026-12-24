import { redirect } from "next/navigation";
import { getSession } from "@/app/lib/session";
import { getReviews, getInboxMessages } from "@/app/lib/dashboard/feedback";
import FeedbackClient from "./FeedbackClient";

// Reviews + inbound email live-read on each visit.
export const dynamic = "force-dynamic";

export default async function FeedbackPage() {
  const session = await getSession();
  if (!session?.userId) redirect("/");
  // Super-admin only — reviews and inbound mail are company-wide.
  if (session.role !== "super_admin") redirect("/dashboard");

  const [reviews, inbox] = await Promise.all([getReviews(), getInboxMessages()]);

  return <FeedbackClient reviews={reviews} inbox={inbox} />;
}
