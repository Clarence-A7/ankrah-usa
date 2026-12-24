"use client";

import { useState } from "react";
import styles from "./Review.module.css";

const RATING_WORDS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

export function ReviewForm({
  token,
  invoiceNumber,
  name,
  city,
  presetStars,
  existingRating,
  existingFeedback,
}: {
  token: string;
  invoiceNumber: string;
  name: string;
  city: string;
  presetStars: number;
  existingRating: number;
  existingFeedback: string;
}) {
  const [rating, setRating] = useState<number>(existingRating || presetStars || 0);
  const [hover, setHover] = useState<number>(0);
  const [feedback, setFeedback] = useState<string>(existingFeedback || "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>("");
  const [done, setDone] = useState(false);

  const firstName = (name || "").trim().split(/\s+/)[0] || "there";
  const shown = hover || rating;

  async function submit() {
    if (rating < 1) {
      setError("Please tap a star to rate your delivery.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, rating, feedback }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "Something went wrong. Please try again.");
        setSubmitting(false);
        return;
      }
      setDone(true);
    } catch {
      setError("Network error. Please try again.");
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div className={styles.card}>
        <p className={styles.brand}>Ankrah F&amp;L</p>
        <div className={styles.done}>
          <div className={styles.doneIcon} aria-hidden>
            ✓
          </div>
          <p className={styles.doneTitle}>Thank you{firstName ? `, ${firstName}` : ""}!</p>
          <p className={styles.doneText}>
            Your feedback on shipment #{invoiceNumber}{" "}
            has been sent to our team. We appreciate you shipping with Ankrah&nbsp;F&amp;L.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.card}>
      <p className={styles.brand}>Ankrah F&amp;L</p>
      <h1 className={styles.title}>Rate your delivery</h1>
      <p className={styles.sub}>
        Hi {firstName} — shipment #{invoiceNumber}
        {city ? ` to ${city}` : ""}. How did it go?
      </p>

      <div
        className={styles.stars}
        role="radiogroup"
        aria-label="Delivery rating, 1 to 5 stars"
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={`${n} star${n > 1 ? "s" : ""}`}
            className={`${styles.star} ${n <= shown ? styles.starOn : ""}`}
            onClick={() => {
              setRating(n);
              setError("");
            }}
            onMouseEnter={() => setHover(n)}
            onMouseLeave={() => setHover(0)}
          >
            ★
          </button>
        ))}
      </div>
      <p className={styles.ratingHint}>{RATING_WORDS[shown] || "\u00a0"}</p>

      <label className={styles.label} htmlFor="review-feedback">
        Tell us more (optional)
      </label>
      <textarea
        id="review-feedback"
        className={styles.textarea}
        value={feedback}
        maxLength={4000}
        placeholder="What went well, or what we could do better…"
        onChange={(e) => setFeedback(e.target.value)}
      />

      <button
        type="button"
        className={styles.submit}
        onClick={submit}
        disabled={submitting}
      >
        {submitting ? "Sending…" : existingRating ? "Update review" : "Submit review"}
      </button>

      <p className={styles.error} role="alert">
        {error || "\u00a0"}
      </p>
    </div>
  );
}
