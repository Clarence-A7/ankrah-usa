"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { MapPin, ChevronDown } from "lucide-react";
import { useAuth } from "./providers/AuthProvider";
import { listAssignableZones, type AssignableZone } from "@/app/actions/zones";

const COOKIE = "zone_view";

function readCookie(name: string): string {
  if (typeof document === "undefined") return "";
  const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : "";
}

function writeCookie(name: string, value: string) {
  // 30-day persistence, site-wide. Empty value → clear (back to "all zones").
  if (value) {
    document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${60 * 60 * 24 * 30}`;
  } else {
    document.cookie = `${name}=; path=/; max-age=0`;
  }
}

/**
 * Super-admin-only "view by zone" lens. Lets a super admin narrow the origin
 * dashboards (pickups, invoices, payments, vehicles, containers, carriers,
 * compliance, metrics) to one consolidation zone, or see all zones. The choice
 * is stored in the `zone_view` cookie and read server-side by getZoneViewScope,
 * so it applies consistently everywhere. Renders nothing for non-super-admins.
 */
export default function ZoneViewSwitcher() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [zones, setZones] = useState<AssignableZone[]>([]);
  const [value, setValue] = useState<string>("");
  const isSuper = user?.role === "super_admin";

  useEffect(() => {
    if (!isSuper) return;
    let active = true;
    (async () => {
      const loaded = await listAssignableZones().catch(() => [] as AssignableZone[]);
      if (!active) return;
      // If the stored zone no longer exists (deleted/renamed away), fall back to
      // "all" so the super admin is never stuck on a permanently-empty view.
      const current = readCookie(COOKIE);
      const stale = Boolean(current) && !loaded.some((z) => z.id === current);
      if (stale) writeCookie(COOKIE, "");
      setZones(loaded);
      setValue(stale ? "" : current);
      if (stale) router.refresh();
    })();
    return () => {
      active = false;
    };
  }, [isSuper, router]);

  const label = useMemo(() => {
    const z = zones.find((zz) => zz.id === value);
    if (!z) return "All zones";
    return z.number != null ? `Zone ${z.number}` : z.name;
  }, [zones, value]);

  if (isLoading || !isSuper || zones.length === 0) return null;

  const onChange = (next: string) => {
    setValue(next);
    writeCookie(COOKIE, next);
    router.refresh();
  };

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "0.5rem",
        padding: "0.5rem 1.25rem",
        borderBottom: "1px solid #e2e8f0",
        background: value ? "#eff6ff" : "#f8fafc",
      }}
      title="Super admin: narrow origin shipments & invoices to one zone, or view all"
    >
      <MapPin size={15} color={value ? "#1d4ed8" : "#64748b"} />
      <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "#475569" }}>
        Viewing:
      </span>
      <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label="View shipments by zone"
          style={{
            appearance: "none",
            padding: "0.3rem 1.6rem 0.3rem 0.6rem",
            border: "1px solid #cbd5e1",
            borderRadius: 8,
            background: "#fff",
            fontSize: "0.82rem",
            fontWeight: 600,
            color: value ? "#1d4ed8" : "#334155",
            cursor: "pointer",
          }}
        >
          <option value="">All zones</option>
          {zones.map((z) => (
            <option key={z.id} value={z.id}>
              {z.number != null ? `Zone ${z.number} — ` : ""}
              {z.name}
            </option>
          ))}
        </select>
        <ChevronDown
          size={14}
          color="#64748b"
          style={{ position: "absolute", right: 6, pointerEvents: "none" }}
        />
      </div>
      {value && (
        <span style={{ fontSize: "0.72rem", color: "#1d4ed8" }}>
          showing {label} only
        </span>
      )}
    </div>
  );
}
