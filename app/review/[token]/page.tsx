import { verifyReviewToken } from "@/app/lib/review-token";
import { db } from "@/app/lib/db";
import { ReviewForm } from "./ReviewForm";
import styles from "./Review.module.css";

// Public, token-authed route (middleware guards only / and /dashboard). Dynamic:
// it verifies the signed token and reads live review state on every request.
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Ankrah F&L — Rate your delivery",
  robots: { index: false, follow: false },
};

// Mobile-first: customers open this from the delivery email on a phone.
export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#2e63af",
  viewportFit: "cover" as const,
};

function InvalidCard() {
  return (
    <main className={styles.wrap}>
      <div className={styles.card}>
        <p className={styles.brand}>Ankrah F&amp;L</p>
        <div className={styles.done}>
          <p className={styles.doneTitle}>Link not valid</p>
          <p className={styles.doneText}>
            This review link is invalid or has expired. If you still want to leave
            feedback, you can do it from your account under the shipment, or reply
            to your delivery email.
          </p>
        </div>
      </div>
    </main>
  );
}

export default async function ReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ stars?: string }>;
}) {
  const { token } = await params;
  const sp = await searchParams;

  const invoiceId = await verifyReviewToken(token);
  if (!invoiceId) return <InvalidCard />;

  const invoice = await db.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      invoiceNumber: true,
      consignerName: true,
      destinationCity: true,
      review: { select: { rating: true, feedback: true } },
    },
  });
  if (!invoice) return <InvalidCard />;

  const parsed = Number.parseInt(sp.stars ?? "", 10);
  const presetStars =
    Number.isInteger(parsed) && parsed >= 1 && parsed <= 5 ? parsed : 0;

  return (
    <main className={styles.wrap}>
      <ReviewForm
        token={token}
        invoiceNumber={invoice.invoiceNumber}
        name={invoice.consignerName}
        city={invoice.destinationCity}
        presetStars={presetStars}
        existingRating={invoice.review?.rating ?? 0}
        existingFeedback={invoice.review?.feedback ?? ""}
      />
    </main>
  );
}
