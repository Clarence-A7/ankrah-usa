"use client";

import { useMemo, useState } from "react";
import styles from "./Feedback.module.css";
import type { ReviewRow, InboxRow } from "@/app/lib/dashboard/feedback";

function stars(rating: number): string {
  const n = Math.max(0, Math.min(5, rating));
  return "★".repeat(n) + "☆".repeat(5 - n);
}

function when(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function FeedbackClient({
  reviews,
  inbox,
}: {
  reviews: ReviewRow[];
  inbox: InboxRow[];
}) {
  const [tab, setTab] = useState<"reviews" | "inbox">("reviews");
  const [openId, setOpenId] = useState<string | null>(null);

  const avg = useMemo(() => {
    if (reviews.length === 0) return 0;
    const sum = reviews.reduce((s, r) => s + r.rating, 0);
    return sum / reviews.length;
  }, [reviews]);

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>Feedback</h1>
        <p className={styles.subtitle}>
          Customer reviews and incoming email in one place.
        </p>
      </div>

      <div className={styles.tabs} role="tablist" aria-label="Feedback sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "reviews"}
          className={`${styles.tab} ${tab === "reviews" ? styles.tabActive : ""}`}
          onClick={() => setTab("reviews")}
        >
          Reviews <span className={styles.count}>{reviews.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "inbox"}
          className={`${styles.tab} ${tab === "inbox" ? styles.tabActive : ""}`}
          onClick={() => setTab("inbox")}
        >
          Inbox <span className={styles.count}>{inbox.length}</span>
        </button>
      </div>

      {tab === "reviews" ? (
        reviews.length === 0 ? (
          <p className={styles.empty}>No reviews yet. They’ll appear here as customers rate their deliveries.</p>
        ) : (
          <>
            <div className={styles.summary}>
              <span className={styles.avg}>{avg.toFixed(1)}</span>
              <span className={styles.avgStars} aria-hidden>
                {stars(Math.round(avg))}
              </span>
              <span className={styles.avgMeta}>
                {reviews.length} review{reviews.length === 1 ? "" : "s"}
              </span>
            </div>
            <div className={styles.list}>
              {reviews.map((r) => (
                <div key={r.id} className={styles.card}>
                  <div className={styles.cardTop}>
                    <p className={styles.name}>{r.reviewerName || "Customer"}</p>
                    <span className={styles.rowStars} aria-label={`${r.rating} out of 5`}>
                      {stars(r.rating)}
                    </span>
                  </div>
                  <p className={styles.meta}>
                    {r.destinationCity ? `${r.destinationCity} · ` : ""}#{r.invoiceNumber}
                    <span className={styles.badge}>{r.source}</span>
                  </p>
                  {r.feedback ? (
                    <p className={styles.feedback}>{r.feedback}</p>
                  ) : (
                    <p className={styles.noFeedback}>No written feedback.</p>
                  )}
                </div>
              ))}
            </div>
          </>
        )
      ) : inbox.length === 0 ? (
        <p className={styles.empty}>
          No messages yet. Approved mailboxes are polled automatically — add one in Settings.
        </p>
      ) : (
        <div className={styles.list}>
          {inbox.map((m) => {
            const open = openId === m.id;
            return (
              <div key={m.id} className={styles.card}>
                <button
                  type="button"
                  className={styles.msgButton}
                  aria-expanded={open}
                  onClick={() => setOpenId(open ? null : m.id)}
                >
                  <div className={styles.cardTop}>
                    <p className={styles.name}>
                      {m.fromName || m.fromAddr || "Unknown sender"}
                    </p>
                    <span className={styles.meta}>{when(m.receivedAt)}</span>
                  </div>
                  <p className={styles.msgSubject}>{m.subject || "(no subject)"}</p>
                  {!open && <p className={styles.snippet}>{m.snippet || ""}</p>}
                  <p className={styles.mailboxTag}>
                    {m.fromAddr && m.fromName ? `${m.fromAddr} · ` : ""}to {m.mailbox}
                  </p>
                </button>
                {open && <p className={styles.body}>{m.body || m.snippet || "(empty message)"}</p>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
