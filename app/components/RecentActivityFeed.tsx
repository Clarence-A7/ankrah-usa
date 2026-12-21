"use client";

/**
 * RecentActivityFeed
 * ------------------
 * Phone-first, super_admin-only live feed of company activity: new
 * bookings, pipeline status changes, customer payments, and deliveries.
 * Built to be opened on a phone (Add to Home Screen) and glanced at.
 *
 * Security: data comes from /api/activity, which authenticates via the
 * session cookie (`credentials: "same-origin"`) and gates to super_admin
 * server-side. This component never receives a role and infers nothing —
 * a 401/403 renders a plain message, never a redirect built from client
 * state, and never echoes response internals.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./styles/RecentActivityFeed.module.css";

const REFRESH_INTERVAL_MS = 60_000;

type ActivityType = "booking" | "status" | "payment" | "delivery";

interface ActivityEvent {
  id: string;
  type: ActivityType;
  invoiceNumber: string;
  title: string;
  detail: string | null;
  amount: number | null;
  at: string;
}

interface ActivityCounts {
  bookingsToday: number;
  statusChangesToday: number;
  deliveredToday: number;
  paymentsToday: number;
  paymentsTodayAmount: number;
  inTransitNow: number;
  at: string;
}

type LoadState =
  | { status: "loading" }
  | { status: "error"; code: number | null }
  | { status: "ready"; events: ActivityEvent[]; fetchedAt: Date };

const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const relativeTime = (iso: string): string => {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diffMs / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
};

const TYPE_DOT: Record<ActivityType, string> = {
  booking: styles.dotBooking,
  status: styles.dotStatus,
  payment: styles.dotPayment,
  delivery: styles.dotDelivery,
};

const currencyWhole = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export default function RecentActivityFeed() {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [counts, setCounts] = useState<ActivityCounts | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    // Counts are a non-blocking enhancement: fetch them alongside the feed, but
    // a counts failure never blanks the feed (and vice versa).
    void (async () => {
      try {
        const res = await fetch("/api/activity/counts", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) return;
        const body = (await res.json()) as { data: ActivityCounts };
        setCounts(body.data);
      } catch {
        /* leave the last good counts in place */
      }
    })();

    try {
      const res = await fetch("/api/activity", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      });

      if (!res.ok) {
        setState({ status: "error", code: res.status });
        return;
      }

      const body = (await res.json()) as { data: ActivityEvent[] };
      setState({ status: "ready", events: body.data, fetchedAt: new Date() });
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setState({ status: "error", code: null });
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, REFRESH_INTERVAL_MS);
    return () => {
      clearInterval(id);
      controllerRef.current?.abort();
    };
  }, [load]);

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <header className={styles.header}>
          <div>
            <p className={styles.eyebrow}>Ankrah F&amp;L — Operations</p>
            <h1 className={styles.title}>Recent Activity</h1>
          </div>
          <div className={styles.headerActions}>
            {state.status === "ready" && (
              <span className={styles.updatedAt}>
                Updated {relativeTime(state.fetchedAt.toISOString())}
              </span>
            )}
            <button
              type="button"
              onClick={load}
              className="btn btn-outline btn-sm"
            >
              Refresh
            </button>
          </div>
        </header>

        {counts && (
          <section className={styles.counts} aria-label="Live activity counts">
            <div className={`${styles.countCard} ${styles.cBooking}`}>
              <span className={styles.countNum}>{counts.bookingsToday}</span>
              <span className={styles.countLabel}>Bookings today</span>
            </div>
            <div className={`${styles.countCard} ${styles.cStatus}`}>
              <span className={styles.countNum}>{counts.statusChangesToday}</span>
              <span className={styles.countLabel}>Status changes today</span>
            </div>
            <div className={`${styles.countCard} ${styles.cPayment}`}>
              <span className={styles.countNum}>{counts.paymentsToday}</span>
              <span className={styles.countLabel}>
                Payments today
                {counts.paymentsTodayAmount > 0
                  ? ` · ${currencyWhole.format(counts.paymentsTodayAmount)}`
                  : ""}
              </span>
            </div>
            <div className={`${styles.countCard} ${styles.cDelivery}`}>
              <span className={styles.countNum}>{counts.deliveredToday}</span>
              <span className={styles.countLabel}>Delivered today</span>
            </div>
            <div className={`${styles.countCard} ${styles.cTransit}`}>
              <span className={styles.countNum}>{counts.inTransitNow}</span>
              <span className={styles.countLabel}>In transit now</span>
            </div>
          </section>
        )}

        {state.status === "loading" && (
          <div className={styles.stateCard} aria-busy="true" aria-live="polite">
            Loading activity…
          </div>
        )}

        {state.status === "error" && (
          <div className={styles.stateCard}>
            <p className={styles.stateText}>
              {state.code === 401
                ? "Your session has expired. Sign in again to view activity."
                : state.code === 403
                  ? "This feed is available to super admins only."
                  : "Couldn't load recent activity."}
            </p>
            {state.code !== 401 && state.code !== 403 && (
              <button
                type="button"
                onClick={load}
                className="btn btn-outline btn-sm"
              >
                Try again
              </button>
            )}
          </div>
        )}

        {state.status === "ready" && state.events.length === 0 && (
          <div className={styles.stateCard}>
            <p className={styles.stateText}>No recent activity yet.</p>
          </div>
        )}

        {state.status === "ready" && state.events.length > 0 && (
          <ul className={styles.feed}>
            {state.events.map((ev) => (
              <li key={ev.id} className={styles.row}>
                <span
                  className={`${styles.dot} ${TYPE_DOT[ev.type]}`}
                  aria-hidden
                />
                <div className={styles.rowBody}>
                  <p className={styles.rowTitle}>
                    {ev.title}
                    {ev.type === "payment" && ev.amount != null
                      ? ` · ${currency.format(ev.amount)}`
                      : ""}
                  </p>
                  <p className={styles.rowMeta}>
                    <span className={styles.invoice}>{ev.invoiceNumber}</span>
                    {ev.detail ? ` · ${ev.detail}` : ""}
                  </p>
                </div>
                <time className={styles.time} dateTime={ev.at}>
                  {relativeTime(ev.at)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
