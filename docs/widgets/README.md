# Ankrah F&L — Home Screen widgets

Two ways to keep an eye on operations from your iPhone/iPad Home Screen.

## 1. Launcher tile (Claude widget) — no setup, no data on the tile

A deep‑navy tile that opens the in‑app **Recent Activity** feed in one tap. It
shows no data (just the four brand colours naming the event types), so nothing
private is ever on your Home Screen. Built via the Claude iPhone app; place it
from there.

## 2. Secured live‑count widget (Scriptable) — shows the numbers on the tile

[`ankrah-activity-count.js`](./ankrah-activity-count.js) is a **Scriptable**
widget that shows **today's** counts — bookings, status changes, payments,
deliveries — plus **shipments in transit now**, read live from the server.

### Why a token (and why it's safe)

A Home Screen widget can't hold your login session, so it authenticates with a
**read‑only bearer token**:

- The token reads **only** `/api/activity/counts` — aggregate numbers. It can
  **never** see customer, invoice, or payment detail, and can never change
  anything.
- It lives in the **iOS Keychain** (encrypted, on your device). It is **never**
  written into the shared script file.
- Only its SHA‑256 is stored on the server — the raw value is shown **once** at
  creation.
- The server re‑checks that you're still a **super admin** on every request, so
  a demoted/removed account's token stops working instantly.
- You can **revoke** it any time, which kills it immediately.

### Install (once)

1. Install **Scriptable** from the App Store (free).
2. In the terminal: **Settings → Home Screen Widget → Create a token**, give it
   a label (e.g. "My iPhone"), and **copy** the token (`ankw_…`). It is shown
   only once — if you lose it, revoke it and make a new one.
3. Open Scriptable → **＋** (new script) → paste the contents of
   `ankrah-activity-count.js` → name it **Ankrah Activity**.
4. **Run the script once inside the Scriptable app** (the ▶ button): paste your
   token → **Save**. (Re‑run it any time to change or remove the token.)
5. Home Screen → long‑press → **＋** → **Scriptable** → add the widget → long‑
   press the widget → **Edit Widget** → **Script = Ankrah Activity**. Any size
   works. Tapping the widget opens the live feed.

The widget refreshes about every 15 minutes (iOS decides the exact timing).

### Endpoint

`GET https://terminal.ankrahfl.com/api/activity/counts`
Header: `Authorization: Bearer <your token>`

```json
{ "data": {
  "bookingsToday": 0, "statusChangesToday": 0, "deliveredToday": 0,
  "paymentsToday": 0, "paymentsTodayAmount": 0, "inTransitNow": 0,
  "at": "2026-12-21T19:51:23.013Z"
} }
```

The same endpoint also powers the **in‑app live‑count strip** at the top of the
Recent Activity page, authenticated by your normal super‑admin session.

### If something's off

- **Widget says "paste your token":** you haven't run the script in the
  Scriptable app yet (step 4).
- **Widget says "Couldn't load counts":** check connectivity, or the token may
  have been revoked — run the script in Scriptable and re‑enter a fresh one.
- **Lost the token:** revoke it in Settings → Home Screen Widget and create a
  new one; paste the new one into the script.
