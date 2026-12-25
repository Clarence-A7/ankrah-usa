// Ankrah F&L — Recent Activity counts
// =====================================================================
// A Scriptable Home Screen widget that shows TODAY's live activity counts
// (bookings, status changes, payments, deliveries) and shipments in transit
// now, read from the secured super-admin counts endpoint.
//
// Why Scriptable and not the Claude widget: a secured live count needs a login
// the widget can't safely hold. Scriptable stores your token in the iOS
// Keychain (encrypted, on-device, never in this shared file), and sends it as
// a bearer token. The token is read-only (counts only — no customer, invoice,
// or payment detail) and you can revoke it any time in the terminal:
//   Settings → Home Screen Widget.
//
// SETUP (once):
//   1. Install "Scriptable" from the App Store (free).
//   2. In the terminal: Settings → Home Screen Widget → Create a token, copy it.
//   3. Add this script to Scriptable (new script, paste, name it "Ankrah Activity").
//   4. RUN the script once inside the Scriptable app → paste the token → Save.
//   5. Home Screen → add a Scriptable widget → long-press it → Edit Widget →
//      Script = "Ankrah Activity". (Any size works.)
// To change the token later, just run the script in the app again.
// =====================================================================

const ENDPOINT = "https://terminal.ankrahfl.com/api/activity/counts";
const FEED_URL = "https://terminal.ankrahfl.com/dashboard/admins/activity";
const KEY = "ankrahActivityToken"; // Keychain key (on-device, encrypted)

// ── Brand palette ────────────────────────────────────────────────────
const NAVY = new Color("#13315c");
const WHITE = new Color("#ffffff");
const MUTED = new Color("#ffffffb3");
const BOOKING = new Color("#6aa6f5");
const STATUS = new Color("#74d0f3");
const PAYMENT = new Color("#41ce82");
const DELIVERY = new Color("#ffffff");
const TRANSIT = new Color("#e3b062");

// ── Token management (only possible when run inside the Scriptable app) ──
async function promptForToken() {
  const a = new Alert();
  a.title = "Ankrah widget token";
  a.message =
    "Paste the token from the terminal:\nSettings → Home Screen Widget → Create a token.";
  a.addSecureTextField("ankw_…", Keychain.contains(KEY) ? Keychain.get(KEY) : "");
  a.addAction("Save");
  if (Keychain.contains(KEY)) a.addDestructiveAction("Remove token");
  a.addCancelAction("Cancel");
  const idx = await a.presentAlert();
  if (idx === 0) {
    const v = a.textFieldValue(0).trim();
    if (v) Keychain.set(KEY, v);
  } else if (idx === 1 && Keychain.contains(KEY)) {
    Keychain.remove(KEY);
  }
}

// ── Data ─────────────────────────────────────────────────────────────
async function fetchCounts(token) {
  const req = new Request(ENDPOINT);
  req.headers = { Authorization: "Bearer " + token };
  req.timeoutInterval = 15;
  const body = await req.loadJSON(); // throws on non-JSON / network error
  if (!body || !body.data) throw new Error("bad response");
  return body.data;
}

function money(n) {
  if (!n) return "";
  return " · $" + Math.round(n).toLocaleString("en-US");
}

// ── Rendering ────────────────────────────────────────────────────────
function addTile(parent, value, label, color, numSize, labelSize) {
  const cell = parent.addStack();
  cell.layoutVertically();
  cell.spacing = 1;
  const n = cell.addText(String(value));
  n.font = Font.boldSystemFont(numSize);
  n.textColor = color;
  n.lineLimit = 1;
  const l = cell.addText(label);
  l.font = Font.systemFont(labelSize);
  l.textColor = MUTED;
  l.lineLimit = 2;
  l.minimumScaleFactor = 0.8;
  return cell;
}

function header(widget, title, big) {
  const h = widget.addStack();
  h.centerAlignContent();
  const t = h.addText(title);
  t.font = Font.boldSystemFont(big ? 17 : 15);
  t.textColor = WHITE;
  h.addSpacer();
  const d = h.addText(
    new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })
  );
  d.font = Font.systemFont(11);
  d.textColor = MUTED;
}

function render(widget, data, family) {
  const metrics = [
    [data.bookingsToday, "Bookings", BOOKING],
    [data.statusChangesToday, "Status", STATUS],
    [data.paymentsToday, "Payments" + money(data.paymentsTodayAmount), PAYMENT],
    [data.deliveredToday, "Delivered", DELIVERY],
  ];

  if (family === "small") {
    header(widget, "Activity", false);
    widget.addSpacer(8);
    for (let r = 0; r < 2; r++) {
      const row = widget.addStack();
      row.spacing = 10;
      for (let c = 0; c < 2; c++) {
        const [v, lbl, col] = metrics[r * 2 + c];
        addTile(row, v, lbl, col, 22, 9.5);
        if (c === 0) row.addSpacer();
      }
      if (r === 0) widget.addSpacer(8);
    }
    return;
  }

  // medium / large / extraLarge
  header(widget, "Recent activity", true);
  widget.addSpacer(family === "small" ? 8 : 12);
  const row = widget.addStack();
  row.spacing = 6;
  for (let i = 0; i < metrics.length; i++) {
    const [v, lbl, col] = metrics[i];
    addTile(row, v, lbl, col, 26, 11);
    row.addSpacer();
  }
  addTile(row, data.inTransitNow, "In transit now", TRANSIT, 26, 11);

  if (family === "large" || family === "extraLarge") {
    widget.addSpacer(14);
    const note = widget.addText("Tap to open the live feed");
    note.font = Font.systemFont(12);
    note.textColor = MUTED;
  }
}

function renderError(widget, hasToken) {
  const t = widget.addText("Recent activity");
  t.font = Font.boldSystemFont(15);
  t.textColor = WHITE;
  widget.addSpacer(8);
  const m = widget.addText(
    hasToken
      ? "Couldn't load counts. Check your connection, or your token may be revoked — run this script in Scriptable to re-enter it."
      : "Open this script in the Scriptable app to paste your token."
  );
  m.font = Font.systemFont(12);
  m.textColor = MUTED;
}

// ── Main ─────────────────────────────────────────────────────────────
const inApp = !config.runsInWidget;
if (inApp) await promptForToken();

const token = Keychain.contains(KEY) ? Keychain.get(KEY) : null;
const family = config.widgetFamily || "medium";

const widget = new ListWidget();
widget.backgroundColor = NAVY;
widget.setPadding(14, 16, 14, 16);
widget.url = FEED_URL; // tapping the widget opens the live feed
widget.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000); // ~15 min

try {
  if (!token) throw new Error("no token");
  const data = await fetchCounts(token);
  render(widget, data, family);
} catch (e) {
  renderError(widget, !!token);
}

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  if (family === "small") await widget.presentSmall();
  else if (family === "large") await widget.presentLarge();
  else await widget.presentMedium();
}
Script.complete();
