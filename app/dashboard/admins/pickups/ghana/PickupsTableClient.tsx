"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Table } from "../../../../components/ui/Table";
import Button from "../../../../components/ui/Button";
import styles from "../../../styles/dashboard.module.css";
import { InvoiceDetailsModal } from "../../../../components/InvoiceDetailsModal";
import { DispatchDriverModal } from "../../../../components/DispatchDriverModal";
import { ContractedCarrierModal } from "../../../../components/ContractedCarrierModal";
import { DispatchChooserModal } from "../../../../components/DispatchChooserModal";
import PrintInvoiceQRModal from "../../../../components/PrintInvoiceQRModal";
import MarkReceivedConfirmModal from "../../../../components/MarkReceivedConfirmModal";
import { SchedulePickupModal } from "../../../../components/SchedulePickupModal";
import { useAutoRefresh } from "@/app/lib/hooks/useAutoRefresh";
import { Ship, Plane, Printer, PackageCheck, CalendarClock } from "lucide-react";

function formatScheduledPickup(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// Local calendar date (YYYY-MM-DD) of a scheduled pickup, for date-filtering —
// matched against the <input type="date"> value, which is also local.
function scheduledLocalYmd(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Mirrors the INVOICE_STATUS_PIPELINE / "at least" matching pattern your
// project notes describe as needing consolidation into a shared
// lib/invoice-status.ts. Duplicated here locally rather than guessed-imported
// from an unverified path — if that shared file already exists, swap this
// out for the real import. Returned To Hub is deliberately excluded: it's a
// sideways attention state, not a forward pipeline position, so it should
// never match an "at least" check regardless of where it'd numerically sit.
const PIPELINE_ORDER = [
  "Ready For Pickup",
  "Pending Pickup",
  "Collected",
  "Received At Origin",
  "In-Transit",
  "Arrived",
  "Cleared",
  "Received At Hub",
  "Out For Delivery",
  "Delivered",
] as const;

function isAtLeast(status: string, threshold: (typeof PIPELINE_ORDER)[number]) {
  const statusIdx = PIPELINE_ORDER.indexOf(
    status as (typeof PIPELINE_ORDER)[number],
  );
  const thresholdIdx = PIPELINE_ORDER.indexOf(threshold);
  return statusIdx !== -1 && statusIdx >= thresholdIdx;
}

function normalizeStatus(status: string): string {
  return status
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
}

const STATUS_TABS = [
  {
    key: "Ready For Pickup",
    label: "Ready",
    matches: (status: string) => status === "Ready For Pickup",
  },
  {
    key: "Pending Pickup",
    label: "Dispatched",
    matches: (status: string) => status === "Pending Pickup",
  },
  {
    key: "Collected",
    label: "Picked",
    matches: (status: string) => status === "Collected",
  },
  {
    key: "Received At Origin",
    label: "Received",
    // ONLY invoices physically received at the origin hub, awaiting labeling +
    // containerization — this is where the per-invoice Label (QR) action lives.
    // Everything further along moves to the "Shipped" tab.
    matches: (status: string) => status === "Received At Origin",
  },
  {
    key: "Shipped",
    label: "Shipped",
    // Everything PAST origin receiving: In-Transit, Arrived, Cleared, Received
    // At Hub, Out For Delivery, Delivered — plus the sideways Returned To Hub.
    // Read-only (tracked on the Containers / Deliveries pages); this is the
    // origin admin's "beyond received" view, so a Delivered invoice no longer
    // lingers under "Received".
    matches: (status: string) =>
      isAtLeast(status, "In-Transit") ||
      normalizeStatus(status) === "RETURNED_TO_HUB",
  },
] as const;

type StatusKey = (typeof STATUS_TABS)[number]["key"];

interface ReceiveTarget {
  id: string;
  invoiceNumber: string;
  items: { id: string; itemType: string; quantity: number }[];
}

interface QRTarget {
  // The label set is loaded (and frozen on first access) by invoice number in
  // PrintInvoiceQRModal, so the item list no longer needs to travel with it.
  invoiceNumber: string;
}

export default function PickupsTableClient({
  invoicesData,
}: {
  invoicesData: any[];
}) {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedInvoice, setSelectedInvoice] = useState<any | null>(null);
  const [dispatchTargetIds, setDispatchTargetIds] = useState<string[] | null>(
    null,
  );
  // Step one of dispatch: choose employed driver vs contracted carrier.
  const [dispatchChooserIds, setDispatchChooserIds] = useState<string[] | null>(
    null,
  );
  const [reassignTargetIds, setReassignTargetIds] = useState<string[] | null>(
    null,
  );
  // Contracted-carrier flows (separate from employed-driver dispatch/reassign).
  const [carrierDispatchIds, setCarrierDispatchIds] = useState<string[] | null>(
    null,
  );
  const [carrierReassignIds, setCarrierReassignIds] = useState<string[] | null>(
    null,
  );
  const [qrPrintTargets, setQrPrintTargets] = useState<QRTarget[] | null>(null);
  const [receiveTargets, setReceiveTargets] = useState<ReceiveTarget[] | null>(
    null,
  );
  const [scheduleTarget, setScheduleTarget] = useState<any | null>(null);
  const [activeTab, setActiveTab] = useState<StatusKey>(STATUS_TABS[0].key);
  const [searchTerm, setSearchTerm] = useState("");
  // Scheduled-pickup date filter (YYYY-MM-DD) — narrows the Ready/Pending queue
  // to one day's pickups so a whole date can be selected and bulk-dispatched.
  const [scheduleDateFilter, setScheduleDateFilter] = useState("");
  // Super/origin-admin filters: outstanding balance, pickup city, destination city.
  const [outstandingOnly, setOutstandingOnly] = useState(false);
  const [pickupCityFilter, setPickupCityFilter] = useState("");
  const [destCityFilter, setDestCityFilter] = useState("");

  // invoicesData is used directly below (not copied into its own useState),
  // so unlike ContainersClient this page needs no prop-sync effect —
  // router.refresh() handing down a fresh invoicesData prop is enough on
  // its own, since every derived value below is a useMemo keyed on it.
  // Paused while any of the five action modals are open, so a background
  // refresh never lands mid-dispatch, mid-reassign, mid-print, or
  // mid-confirmation.
  useAutoRefresh(() => router.refresh(), {
    intervalMs: 60_000,
    enabled:
      !selectedInvoice &&
      !dispatchTargetIds &&
      !dispatchChooserIds &&
      !reassignTargetIds &&
      !carrierDispatchIds &&
      !carrierReassignIds &&
      !qrPrintTargets &&
      !receiveTargets &&
      !scheduleTarget,
  });

  const normalizedSearch = searchTerm.trim().toLowerCase();
  const isSearching = normalizedSearch.length > 0;

  const matchesSearch = (row: any) => {
    if (!isSearching) return true;
    const haystack = [row.invoiceNumber, row.consignerName, row.consignerPhone]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalizedSearch);
  };

  const searchedData = useMemo(
    () => invoicesData.filter(matchesSearch),
    [invoicesData, normalizedSearch],
  );

  // Distinct, sorted city lists for the filter dropdowns.
  const pickupCities = useMemo(
    () =>
      Array.from(
        new Set(
          invoicesData.map((r) => (r.pickupCity || "").trim()).filter(Boolean),
        ),
      ).sort((a, b) => a.localeCompare(b)),
    [invoicesData],
  );
  const destinationCities = useMemo(
    () =>
      Array.from(
        new Set(
          invoicesData
            .map((r) => (r.destinationCity || "").trim())
            .filter(Boolean),
        ),
      ).sort((a, b) => a.localeCompare(b)),
    [invoicesData],
  );

  const activeTabDef = STATUS_TABS.find((tab) => tab.key === activeTab)!;

  const tabCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const tab of STATUS_TABS) {
      counts[tab.key] = searchedData.filter((row) =>
        tab.matches(row.status),
      ).length;
    }
    return counts;
  }, [searchedData]);

  // While searching, ignore the tab filter so matches in other tabs aren't hidden.
  const filteredData = useMemo(() => {
    let base = isSearching
      ? searchedData
      : searchedData.filter((row) => activeTabDef.matches(row.status));
    if (scheduleDateFilter) {
      base = base.filter(
        (row) => scheduledLocalYmd(row.scheduledPickupAt) === scheduleDateFilter,
      );
    }
    if (outstandingOnly) {
      base = base.filter((row) => Number(row.amountDue) > 0);
    }
    if (pickupCityFilter) {
      base = base.filter(
        (row) => (row.pickupCity || "").trim() === pickupCityFilter,
      );
    }
    if (destCityFilter) {
      base = base.filter(
        (row) => (row.destinationCity || "").trim() === destCityFilter,
      );
    }
    return base;
  }, [
    searchedData,
    activeTabDef,
    isSearching,
    scheduleDateFilter,
    outstandingOnly,
    pickupCityFilter,
    destCityFilter,
  ]);

  // Ready For Pickup invoices have no driver yet — showing an empty/N-D
  // Driver column for the whole tab is just noise. Still shown during a
  // cross-tab search, since results there can be a mix of statuses.
  const showDriverColumn = isSearching || activeTab !== "Ready For Pickup";

  const handleTabChange = (tabKey: StatusKey) => {
    setActiveTab(tabKey);
    setSelectedIds([]);
    setScheduleDateFilter("");
  };

  const handleSelectRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleSelectAll = () => {
    if (selectedIds.length === filteredData.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredData.map((row) => row.id));
    }
  };

  // A single "Dispatch" entry point opens the chooser; the chooser then opens the
  // employed-driver modal or the contracted-carrier modal for the same invoices.
  const handleDispatchShipment = (id: string) => setDispatchChooserIds([id]);
  const handleBulkDispatch = () => setDispatchChooserIds(selectedIds);

  const handleChooseEmployee = () => {
    setDispatchTargetIds(dispatchChooserIds);
    setDispatchChooserIds(null);
  };
  const handleChooseCarrier = () => {
    setCarrierDispatchIds(dispatchChooserIds);
    setDispatchChooserIds(null);
  };

  // Bulk (re)assign of an employed driver on the already-dispatched Pending tab —
  // contracted-carrier initial dispatch doesn't apply there, so this stays direct.
  const handleBulkReassignEmployee = () => {
    setDispatchTargetIds(selectedIds);
  };

  const handleDispatched = () => {
    setSelectedIds([]);
    router.refresh();
  };

  // Change the assigned driver on an already-dispatched (Pending Pickup) invoice
  const handleEditDriver = (id: string) => {
    const targetRow = invoicesData.find((row) => row.id === id);
    if (targetRow && targetRow.status === "Pending Pickup") {
      setReassignTargetIds([id]);
    }
  };

  const handleReassigned = () => {
    setReassignTargetIds(null);
    router.refresh();
  };

  // Change the carrier/driver on a dispatched (not-yet-collected) pickup.
  const handleChangeCarrier = (id: string) => {
    const row = invoicesData.find((r) => r.id === id);
    if (row && row.status === "Pending Pickup") setCarrierReassignIds([id]);
  };

  // Refresh the table behind the modal but DON'T close it — the modal keeps
  // itself open on a successful dispatch to show the copyable driver link, and
  // closes via its own Cancel/Done (onClose) handlers.
  const handleCarrierDone = () => {
    setSelectedIds([]);
    router.refresh();
  };

  const handleMarkReceived = (row: any) => {
    setReceiveTargets([
      { id: row.id, invoiceNumber: row.invoiceNumber, items: row.items || [] },
    ]);
  };

  const handleBulkMarkReceived = () => {
    const targets = filteredData
      .filter((row) => selectedIds.includes(row.id))
      .map((row) => ({
        id: row.id,
        invoiceNumber: row.invoiceNumber,
        items: row.items || [],
      }));
    setReceiveTargets(targets);
  };

  const handleReceived = () => {
    setSelectedIds([]);
    router.refresh();
  };

  const handleSchedule = (row: any) => setScheduleTarget(row);

  const handleScheduled = () => {
    setScheduleTarget(null);
    router.refresh();
  };

  const handlePrintLabel = (row: any) => {
    setQrPrintTargets([{ invoiceNumber: row.invoiceNumber }]);
  };

  const handleBulkPrintLabels = () => {
    const targets = filteredData
      .filter((row) => selectedIds.includes(row.id))
      .map((row) => ({ invoiceNumber: row.invoiceNumber }));
    setQrPrintTargets(targets);
  };

  const getPaymentStatusBadge = (amountDue: number, amountPaid: number) => {
    if (amountDue === 0) {
      return (
        <span
          className="px-2.5 py-0.5 text-xs font-semibold rounded-full border"
          style={{
            backgroundColor: "#f0fdf4",
            color: "#15803d",
            borderColor: "#bbf7d0",
          }}
        >
          Paid
        </span>
      );
    }
    if (amountDue > 0 && amountPaid > 0) {
      return (
        <span
          className="px-2.5 py-0.5 text-xs font-semibold rounded-full border"
          style={{
            backgroundColor: "#fff7ed",
            color: "#c2410c",
            borderColor: "#fed7aa",
          }}
        >
          Partial
        </span>
      );
    }
    return (
      <span
        className="px-2.5 py-0.5 text-xs font-semibold rounded-full border"
        style={{
          backgroundColor: "#fef2f2",
          color: "#b91c1c",
          borderColor: "#fecaca",
        }}
      >
        Unpaid
      </span>
    );
  };

  const STATUS_BADGE_COLORS: Record<
    string,
    { bg: string; text: string; border: string }
  > = {
    "Received At Origin": { bg: "#eff6ff", text: "#1d4ed8", border: "#bfdbfe" },
    "In-Transit": { bg: "#fff7ed", text: "#c2410c", border: "#fed7aa" },
    Arrived: { bg: "#fff7ed", text: "#c2410c", border: "#fed7aa" },
    Cleared: { bg: "#f0fdf4", text: "#15803d", border: "#bbf7d0" },
    "Received At Hub": { bg: "#f0fdf4", text: "#15803d", border: "#bbf7d0" },
    "Out For Delivery": { bg: "#faf5ff", text: "#7e22ce", border: "#e9d5ff" },
    Delivered: { bg: "#f0fdf4", text: "#15803d", border: "#bbf7d0" },
  };

  const getStatusBadge = (status: string) => {
    const colors = STATUS_BADGE_COLORS[status] || {
      bg: "#f3f4f6",
      text: "#374151",
      border: "#e5e7eb",
    };
    return (
      <span
        className="px-2.5 py-0.5 text-xs font-semibold rounded-full border"
        style={{
          backgroundColor: colors.bg,
          color: colors.text,
          borderColor: colors.border,
        }}
      >
        {status}
      </span>
    );
  };

  // Action buttons only make sense within a single, homogeneous queue
  // (Ready/Dispatched/Picked/Received). The "Shipped" tab spans many pipeline
  // statuses, and a cross-tab search can mix statuses too — in both cases a
  // single per-row action would be wrong for most rows, so Status replaces
  // Action there. The Received tab is homogeneous again, so it keeps its
  // Action column (and the per-invoice Label button).
  const showStatusColumn = isSearching || activeTab === "Shipped";

  // Scheduled-pickup is only meaningful pre-collection (Ready / Dispatched),
  // and during a cross-status search.
  const showScheduleColumn =
    isSearching ||
    activeTab === "Ready For Pickup" ||
    activeTab === "Pending Pickup";

  const columns = [
    {
      header: (
        <input
          type="checkbox"
          className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
          checked={
            filteredData.length > 0 &&
            selectedIds.length === filteredData.length
          }
          onChange={handleSelectAll}
        />
      ),
      render: (row: any) => (
        <div className="flex justify-center items-center w-full">
          <input
            type="checkbox"
            className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
            checked={selectedIds.includes(row.id)}
            onChange={() => handleSelectRow(row.id)}
          />
        </div>
      ),
    },
    {
      header: "Invoice",
      render: (row: any) => (
        <button
          className={styles.linkButton}
          onClick={() => setSelectedInvoice(row)}
        >
          {row.invoiceNumber}
        </button>
      ),
    },
    { header: "Consigner", render: (row: any) => row.consignerName },
    { header: "Contact", render: (row: any) => row.consignerPhone },
    {
      header: "Route",
      render: (row: any) => (
        <>
          {row.pickupCity}, {row.pickupState} → <br />
          {row.destinationCity}
        </>
      ),
    },
    {
      header: "Mode",
      render: (row: any) => {
        const mode = row.shipmentMode?.toUpperCase();
        if (mode === "OCEAN") {
          return (
            <div
              className="flex items-center justify-center text-blue-600 w-full"
              title="Ocean Freight"
            >
              <Ship size={18} strokeWidth={2.5} />
            </div>
          );
        }
        if (mode === "AIR") {
          return (
            <div
              className="flex items-center justify-center text-indigo-600 w-full"
              title="Air Freight"
            >
              <Plane size={18} strokeWidth={2.5} className="rotate-45" />
            </div>
          );
        }
        return (
          <div className="text-center text-gray-400 font-mono text-xs w-full">
            {row.shipmentMode || "—"}
          </div>
        );
      },
    },
    {
      header: "Payment Status",
      render: (row: any) => {
        const due = Number(row.amountDue || 0);
        const paid = Number(row.amountPaid || 0);
        return getPaymentStatusBadge(due, paid);
      },
    },
    ...(showDriverColumn
      ? [
          {
            header: "Driver",
            render: (row: any) => row.driverName || "N/D",
          },
        ]
      : []),
    ...(showScheduleColumn
      ? [
          {
            header: "Scheduled Pickup",
            render: (row: any) => (
              <span
                style={{
                  fontSize: "0.8125rem",
                  color: row.scheduledPickupAt ? "#0f172a" : "#9ca3af",
                }}
              >
                {formatScheduledPickup(row.scheduledPickupAt)}
              </span>
            ),
          },
        ]
      : []),
    {
      header: showStatusColumn ? "Status" : "Action",
      render: (row: any) => {
        if (showStatusColumn) {
          // In the Received tab the column shows status, but "Received At Origin"
          // rows still need their per-invoice Label (QR) action — the labels get
          // stuck on each item before containerization, so this can't be hidden.
          if (row.status === "Received At Origin") {
            return (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.375rem",
                  alignItems: "flex-start",
                }}
              >
                {getStatusBadge(row.status)}
                <Button
                  className={styles.actionBtn}
                  onClick={() => handlePrintLabel(row)}
                >
                  <Printer size={14} style={{ marginRight: "0.25rem" }} />
                  Label
                </Button>
              </div>
            );
          }
          return getStatusBadge(row.status);
        }
        if (row.status === "Received At Origin") {
          return (
            <Button
              className={styles.actionBtn}
              onClick={() => handlePrintLabel(row)}
            >
              <Printer size={14} style={{ marginRight: "0.25rem" }} />
              Label
            </Button>
          );
        }
        if (row.status === "Collected") {
          return (
            <Button
              className={styles.actionBtn}
              onClick={() => handleMarkReceived(row)}
            >
              <PackageCheck size={14} style={{ marginRight: "0.25rem" }} />
              Mark as Received
            </Button>
          );
        }
        if (row.status === "Pending Pickup") {
          return (
            <div style={{ display: "flex", gap: "0.375rem", flexWrap: "wrap" }}>
              {row.carrierDispatchId ? (
                <Button
                  className={styles.actionBtn}
                  onClick={() => handleChangeCarrier(row.id)}
                >
                  Change Carrier
                </Button>
              ) : (
                <Button
                  className={styles.actionBtn}
                  onClick={() => handleEditDriver(row.id)}
                >
                  Edit Driver
                </Button>
              )}
              <Button
                className={styles.actionBtn}
                onClick={() => handleSchedule(row)}
              >
                <CalendarClock size={14} style={{ marginRight: "0.25rem" }} />
                {row.scheduledPickupAt ? "Reschedule" : "Schedule"}
              </Button>
            </div>
          );
        }
        return (
          <div style={{ display: "flex", gap: "0.375rem", flexWrap: "wrap" }}>
            <Button
              className={styles.actionBtn}
              onClick={() => handleDispatchShipment(row.id)}
            >
              Dispatch
            </Button>
            <Button
              className={styles.actionBtn}
              onClick={() => handleSchedule(row)}
            >
              <CalendarClock size={14} style={{ marginRight: "0.25rem" }} />
              {row.scheduledPickupAt ? "Reschedule" : "Schedule"}
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <>
      <div className={styles.dashboardContainer}>
        <h1
          style={{
            fontSize: "1.5rem",
            fontWeight: 700,
            color: "#202124",
            margin: "0 0 0.5rem 0",
          }}
        >
          Pickups{" "}
          <span className={styles.titleCount}>
            ({filteredData.length} Active)
          </span>
        </h1>

        <div className={styles.actionControls}>
          <div
            role="tablist"
            aria-label="Filter by status"
            style={{
              display: "flex",
              gap: "0.5rem",
              borderBottom: "1px solid #e5e7eb",
              margin: "1rem 0",
              opacity: isSearching ? 0.5 : 1,
              pointerEvents: isSearching ? "none" : "auto",
            }}
          >
            {STATUS_TABS.map((tab) => {
              const isActive = tab.key === activeTab;
              return (
                <button
                  key={tab.key}
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleTabChange(tab.key)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.375rem",
                    padding: "0.625rem 0.875rem",
                    fontSize: "0.875rem",
                    fontWeight: 700,
                    background: "none",
                    border: "none",
                    borderBottom: isActive
                      ? "2px solid #2563eb"
                      : "2px solid transparent",
                    color: isActive ? "#2563eb" : "#6b7280",
                    cursor: "pointer",
                    transition: "color 0.15s, border-color 0.15s",
                  }}
                >
                  {tab.label}
                  <span
                    style={{
                      fontSize: "0.75rem",
                      fontWeight: 800,
                      padding: "0.0625rem 0.4375rem",
                      borderRadius: "9999px",
                      backgroundColor: isActive ? "#dbeafe" : "#f3f4f6",
                      color: isActive ? "#2563eb" : "#6b7280",
                    }}
                  >
                    {tabCounts[tab.key] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>

          {selectedIds.length > 0 && activeTab === "Collected" && (
            <Button
              variant="primary"
              onClick={handleBulkMarkReceived}
              className={styles.bulkMarkReceivedBtn}
            >
              <PackageCheck size={14} style={{ marginRight: "0.25rem" }} />
              Mark as Received ({selectedIds.length})
            </Button>
          )}

          {selectedIds.length > 0 && activeTab === "Received At Origin" && (
            <Button
              variant="primary"
              onClick={handleBulkPrintLabels}
              className={styles.bulkLabelBtn}
            >
              <Printer size={14} style={{ marginRight: "0.25rem" }} />
              Label Selected ({selectedIds.length})
            </Button>
          )}

          {/* Ready: one entry point → chooser (employed driver or contracted carrier) */}
          {selectedIds.length > 0 && activeTab === "Ready For Pickup" && (
            <Button
              variant="primary"
              onClick={handleBulkDispatch}
              className={styles.bulkDispatchBtn}
            >
              Dispatch Selected ({selectedIds.length})
            </Button>
          )}

          {/* Pending (already dispatched): bulk (re)assign an employed driver */}
          {selectedIds.length > 0 && activeTab === "Pending Pickup" && (
            <Button
              variant="primary"
              onClick={handleBulkReassignEmployee}
              className={styles.bulkDispatchBtn}
            >
              Dispatch Selected ({selectedIds.length})
            </Button>
          )}

          {(activeTab === "Ready For Pickup" ||
            activeTab === "Pending Pickup") &&
            !isSearching && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.375rem",
                }}
              >
                <CalendarClock size={16} style={{ color: "#6b7280" }} />
                <input
                  type="date"
                  value={scheduleDateFilter}
                  onChange={(e) => {
                    setScheduleDateFilter(e.target.value);
                    setSelectedIds([]);
                  }}
                  className={styles.searchInput}
                  style={{ maxWidth: "11rem" }}
                  title="Filter by scheduled pickup date"
                  aria-label="Filter by scheduled pickup date"
                />
                {scheduleDateFilter && (
                  <Button
                    type="button"
                    className={styles.clearBtn}
                    onClick={() => setScheduleDateFilter("")}
                  >
                    Clear date
                  </Button>
                )}
              </div>
            )}

          <input
            type="search"
            name="pickupSearch"
            autoComplete="off"
            placeholder="Search by invoice #, consigner, or phone"
            className={styles.searchInput}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />

          {isSearching && (
            <Button
              onClick={() => setSearchTerm("")}
              className={styles.clearBtn}
              type="button"
            >
              Clear search
            </Button>
          )}

          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              fontSize: "0.85rem",
              color: "#374151",
              whiteSpace: "nowrap",
              cursor: "pointer",
            }}
            title="Show only invoices with an outstanding balance"
          >
            <input
              type="checkbox"
              checked={outstandingOnly}
              onChange={(e) => {
                setOutstandingOnly(e.target.checked);
                setSelectedIds([]);
              }}
            />
            Outstanding balance
          </label>

          <select
            value={pickupCityFilter}
            onChange={(e) => {
              setPickupCityFilter(e.target.value);
              setSelectedIds([]);
            }}
            className={styles.searchInput}
            style={{ maxWidth: "12rem" }}
            aria-label="Filter by pickup city"
            title="Filter by pickup city"
          >
            <option value="">All pickup cities</option>
            {pickupCities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={destCityFilter}
            onChange={(e) => {
              setDestCityFilter(e.target.value);
              setSelectedIds([]);
            }}
            className={styles.searchInput}
            style={{ maxWidth: "12rem" }}
            aria-label="Filter by destination city"
            title="Filter by destination city"
          >
            <option value="">All destination cities</option>
            {destinationCities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        {isSearching && (
          <p
            style={{
              fontSize: "0.8125rem",
              color: "#6b7280",
              margin: "0.5rem 0 0",
            }}
          >
            Showing {filteredData.length} result
            {filteredData.length === 1 ? "" : "s"} for &quot;{searchTerm}
            &quot; across all statuses
          </p>
        )}
        <div className={styles.tableWrapper}>
          <Table columns={columns} data={filteredData} />
        </div>
      </div>

      <InvoiceDetailsModal
        isOpen={selectedInvoice !== null}
        container={selectedInvoice}
        onClose={() => setSelectedInvoice(null)}
      />

      <DispatchChooserModal
        isOpen={dispatchChooserIds !== null}
        count={dispatchChooserIds?.length ?? 0}
        onClose={() => setDispatchChooserIds(null)}
        onEmployee={handleChooseEmployee}
        onCarrier={handleChooseCarrier}
      />

      <DispatchDriverModal
        isOpen={dispatchTargetIds !== null}
        invoiceIds={dispatchTargetIds || []}
        onClose={() => setDispatchTargetIds(null)}
        onDispatched={handleDispatched}
      />

      {/* Reassign: edits the driver on an already-dispatched (Pending Pickup) invoice */}
      <DispatchDriverModal
        isOpen={reassignTargetIds !== null}
        invoiceIds={reassignTargetIds || []}
        mode="reassign"
        onClose={() => setReassignTargetIds(null)}
        onDispatched={handleReassigned}
      />

      {/* Contracted carrier: dispatch a Ready pickup/selection to an ad-hoc carrier */}
      <ContractedCarrierModal
        isOpen={carrierDispatchIds !== null}
        invoiceIds={carrierDispatchIds || []}
        mode="dispatch"
        onClose={() => setCarrierDispatchIds(null)}
        onDone={handleCarrierDone}
      />

      {/* Contracted carrier: change the carrier/driver on a dispatched pickup */}
      <ContractedCarrierModal
        isOpen={carrierReassignIds !== null}
        invoiceIds={carrierReassignIds || []}
        mode="reassign"
        onClose={() => setCarrierReassignIds(null)}
        onDone={handleCarrierDone}
      />

      {qrPrintTargets && qrPrintTargets.length > 0 && (
        <PrintInvoiceQRModal
          invoices={qrPrintTargets}
          onClose={() => setQrPrintTargets(null)}
        />
      )}

      <MarkReceivedConfirmModal
        isOpen={receiveTargets !== null}
        targets={receiveTargets || []}
        onClose={() => setReceiveTargets(null)}
        onReceived={handleReceived}
      />

      <SchedulePickupModal
        isOpen={scheduleTarget !== null}
        invoiceId={scheduleTarget?.id ?? null}
        invoiceNumber={scheduleTarget?.invoiceNumber}
        currentScheduledAt={scheduleTarget?.scheduledPickupAt ?? null}
        onClose={() => setScheduleTarget(null)}
        onScheduled={handleScheduled}
      />
    </>
  );
}
