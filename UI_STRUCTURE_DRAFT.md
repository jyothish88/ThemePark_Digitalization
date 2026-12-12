# ParkPal — Rough UI Structure (v0.1)

Low-fidelity layout of every section and the components it needs. Visuals are placeholders: this file is about **what goes where**.

Legend: `[Button]` · `(icon)` · `▢ card` · `≡ list` · `⟳ live via WebSocket` · **MFE** tag = which micro frontend owns the screen.

---

## 0. App Shell (owned by the Shell, not an MFE)

**Phone (bottom tabs)**
```
┌──────────────────────────────┐
│ ParkPal      (bell 3) (avatar)│ ← TopBar
│ ☀ 31°C · Park open till 22:00│ ← ParkStatusBanner (weather / alerts)
├──────────────────────────────┤
│                              │
│        < active MFE >        │
│                              │
├──────────────────────────────┤
│ (map)  (ticket) (food) (me)  │ ← BottomTabBar
│ Explore Passes  Dine  Profile│
└──────────────────────────────┘
```
**Tablet / desktop web**: the tabs become a left `SideNav`, and the content uses 2 columns (list + map side by side).

Shell components:
- `AppShell`, `TopBar`, `BottomTabBar` / `SideNav` (responsive switch at 768 px)
- `ParkStatusBanner`: rain warning, park-closing countdown
- `NotificationBell` + `NotificationCenter` sheet ⟳
- `ToastHost`: in-app push ("Your window is open!")
- `AuthGate`, `ErrorBoundary` per MFE (one MFE crashing doesn't kill the app)
- `OfflineBar`: "Showing cached waits"

---

## 1. Onboarding & Auth (Shell)

```
Splash → Welcome carousel (3 slides) → Login / Sign up → Link Ticket → Add Family → Home
```
```
┌─ Link your ticket ───────────┐
│  [ 📷 Scan ticket / wristband QR ] │
│  or enter code: [__________] │
│  ▢ Day pass · 12 Dec · 4 guests│
│              [Continue]      │
└──────────────────────────────┘
┌─ Who's with you? ────────────┐
│ ▢ Aarav   👦 112 cm  [edit]  │
│ ▢ Mira    👧  98 cm  [edit]  │
│ [+ Add member]               │
│ Height slider 80 ─●── 200 cm │
│              [Finish]        │
└──────────────────────────────┘
```
Components: `OnboardingCarousel`, `LoginForm`, `SignupForm`, `QRScanner` (expo-camera; manual entry on web), `TicketCard`, `FamilyMemberCard`, `HeightInput` (slider + number), `PrimaryButton`.

---

## 2. Explore (MFE: Park Map & Wait)

### 2a. Home / Map view
```
┌──────────────────────────────┐
│ 🔍 Search rides, food...      │ ← SearchBar
│ [All][Thrill][Kids][Water]   │ ← CategoryChips
│ [✓ Fits my family]  [Sort ▾] │ ← HeightFilterToggle, SortMenu
├──────────────────────────────┤
│  ┌─ custom SVG park map ───┐ │
│  │  🟢5  🟠25   🔴60   ⏸   │ │ ← ParkMap + RideMarkers ⟳
│  │     🍔      📍you        │ │   (colour = wait, ⏸ = paused,
│  │  zones · paths · lake    │ │    dimmed = too short)
│  └──────────────(+)(−)(◎)──┘ │ ← MapControls
├══════ drag-up sheet ═════════┤
│ ≡ Thunder Loop   🟠 25 min ⟳ │ ← BottomSheet with RideListItem
│ ≡ Jungle Splash  🟢  5 min   │
│ ≡ Sky Drop       ⏸ Paused-rain│
└──────────────────────────────┘
```
Desktop: map on the left (60%), ride list on the right (40%).

### 2b. Ride detail
```
┌──────────────────────────────┐
│ ← Thunder Loop        (♡)    │
│ [ hero image ]               │
│ 🟠 25 min wait ⟳  · 6 min walk│ ← WaitBadge, WalkTime
│ Wait today ▁▂▅▇▅▃▂ (chart)   │ ← WaitTrendChart (Mongo history)
│ Min height 120 cm            │
│ ✓ You, Dad  ✗ Mira (98 cm)   │ ← HeightEligibility
│ Thrill ●●●○ · 3 min · Adventure│
│ [ Get Virtual Pass ]         │ → jumps to MFE Virtual Pass
│ [ Navigate on map ]          │
└──────────────────────────────┘
```
Components: `ParkMap`, `MapZoneLayer`, `RideMarker`, `CafeMarker`, `YouAreHereMarker`, `MapControls`, `MapLegend`, `SearchBar`, `CategoryChips`, `HeightFilterToggle`, `SortMenu`, `BottomSheet`, `RideListItem`, `WaitBadge`, `StatusPill` (Open/Paused/Closed), `RideDetailScreen`, `WaitTrendChart`, `HeightEligibility`, `FavouriteButton`, `RouteOverlay` (walking path).

---

## 3. Virtual Pass (MFE: Virtual Pass)

### 3a. My Passes
```
┌──────────────────────────────┐
│ My Passes          2 / 3 used│ ← PassQuotaMeter
│ ▢ Thunder Loop               │
│   10:40 – 11:40  · 4 guests  │
│   🟢 OPEN NOW  [Show QR]     │ ← ActivePassCard ⟳
│ ▢ Sky Drop                   │
│   ⏸ Paused for rain — window │
│     auto-extended to 14:30   │ ← PassStatusNotice ⟳
│ [+ Book a new pass]          │
│ Past passes ▸                │
└──────────────────────────────┘
```
### 3b. Book a slot (3 steps)
```
Step 1 Ride   →   Step 2 Time   →   Step 3 Confirm
┌──────────────────────────────┐
│ Thunder Loop · choose a window│
│ ○ 10:40–11:40  6 left        │ ← SlotPicker ⟳ (live counts
│ ● 11:40–12:40  12 left       │   from Redis)
│ ○ 12:40–13:40  FULL          │
│ Who's riding?                │
│ [✓] You [✓] Dad [✗] Mira(too short)│ ← PartySelector
│ [ Confirm pass ]             │ ← bot check (Turnstile) on web
└──────────────────────────────┘
```
### 3c. Pass QR (fullscreen, high brightness)
```
│  THUNDER LOOP · 11:40–12:40  │
│        ▓▓▓▓ QR ▓▓▓▓          │ ← scanned at the ride entrance
│   Party: 2 · Ticket #A1029   │
│   ⏱ 38 min left in window    │ ← CountdownTimer
```
Components: `PassQuotaMeter`, `PassCard` (states: upcoming / open / paused / used / expired), `PassStatusNotice`, `BookingStepper`, `RidePicker`, `SlotPicker`, `SlotChip`, `PartySelector`, `BotCheck`, `ConfirmSheet`, `PassQRView`, `CountdownTimer`, `EmptyState`.

---

## 4. Dine (MFE: Park Dining)

### 4a. Cafés near you
```
┌──────────────────────────────┐
│ Lunch near you      [Map|List]│
│ [Veg][Kids meals][Quick <10m]│ ← DietFilterChips
│ ▢ Dino Diner · 3 min walk    │
│   ⏱ ready in ~12 min · Busy ▮▮▯│ ← CafeCard (prep time ⟳)
│ ▢ Pirate Pizza · 7 min walk  │
└──────────────────────────────┘
```
### 4b. Menu → Cart → Checkout
```
┌──────────────────────────────┐
│ ← Dino Diner                 │
│ [Burgers][Kids][Drinks]      │ ← MenuCategoryTabs
│ ▢ T-Rex Burger  ₹349  [ + ]  │ ← MenuItemCard (veg/allergen tags)
│ ▢ Kids Nugget box ₹199 [−1+] │ ← QuantityStepper
├──────────────────────────────┤
│ 🛒 2 items · ₹548  [View cart]│ ← CartBar (sticky)
└──────────────────────────────┘
Checkout:
│ Pickup time: ● ASAP (~12m) ○ 12:30 ○ 13:00 │ ← PickupTimePicker
│ Pay: [ Stripe card element (test) ]      │
│ [ Place order ₹548 ]                     │
```
### 4c. Order tracking
```
┌──────────────────────────────┐
│ Order #D-204                 │
│ ●──────●──────○──────○       │ ← OrderStatusTracker ⟳
│ Placed  Preparing Ready  Picked│
│ "Your tray is ready at       │
│  Window 3!"  (push + toast)  │
│        ▓▓ Pickup QR ▓▓       │
│ [ Navigate to Dino Diner ]   │
└──────────────────────────────┘
```
Components: `CafeCard`, `BusyMeter`, `DietFilterChips`, `MenuCategoryTabs`, `MenuItemCard`, `AllergenTags`, `QuantityStepper`, `CartBar`, `CartSheet`, `PickupTimePicker`, `PaymentForm` (Stripe), `OrderStatusTracker`, `PickupQR`, `OrderHistoryList`.

---

## 5. Profile (Shell)

```
│ (avatar) Priya · Day pass 12 Dec │
│ ▸ Family & heights               │ → reuses FamilyMemberCard
│ ▸ My tickets / wristband         │
│ ▸ Notifications (rain, pass, food)│ ← toggles
│ ▸ Favourites                     │
│ ▸ Accessibility (large text, high contrast) │
│ ▸ Language                       │
│ ▸ Log out                        │
```
Components: `ProfileHeader`, `SettingsList`, `ToggleRow`, `FamilyManager`, `TicketList`.

---

## 6. Optional: AI "Plan my day" (Shell or its own MFE)

```
│ 🤖 Plan my day                    │
│ "We have 2 kids, want lunch at 1, │
│  love water rides"     [Send]     │ ← ChatInput
│ ▢ 10:40 Thunder Loop (pass booked)│
│ ▢ 11:30 Jungle Splash (5 min wait)│ ← ItineraryTimeline
│ ▢ 13:00 Dino Diner (order ready)  │
│ [Accept plan]  [Adjust]           │ ← agent books passes and orders
```
Components: `ChatThread`, `ChatInput`, `ItineraryTimeline`, `ActionConfirmCard`.

---

## 7. Ops Console (web only, staff role; same codebase, `/ops` routes)

```
┌──────────┬──────────────────────────────────────────────┐
│ Overview │ KPI: Guests in park 12,480 · Avg wait 27m ·   │ ← KpiTiles ⟳
│ Rides    │ Passes today 3,920 · Orders/hr 640            │
│ Passes   ├───────────────────────┬──────────────────────┤
│ Kitchen  │  Crowd heatmap on     │ Alerts ⟳             │
│ Alerts   │  the same SVG map ⟳   │ ⚠ Rain in 15 min     │
│          │                       │ ⚠ Sky Drop queue >60m│
│          ├───────────────────────┴──────────────────────┤
│          │ Rides table: name · status · wait · queue ·   │
│          │ [Pause ▾ reason] [Reopen]                     │ ← triggers CDC → push
└──────────┴──────────────────────────────────────────────┘
Kitchen board (Kanban):  NEW │ PREPARING │ READY │ PICKED UP
                         cards drag right → "READY" fires the push
Passes: per-ride slot capacity editor + [Call next batch]
```
Components: `OpsLayout`, `KpiTile`, `CrowdHeatmap` (reuses `ParkMap`), `AlertFeed`, `RideOpsTable`, `PauseRideDialog`, `KitchenKanban`, `OrderTicketCard`, `SlotCapacityEditor`, `RoleGuard`.

---

## 8. Shared Design System (`packages/ui`)

| Group | Components |
|---|---|
| Primitives | `Text`, `Button` (primary/secondary/ghost), `IconButton`, `Card`, `Chip`, `Badge`, `Avatar`, `Divider` |
| Inputs | `TextField`, `Slider`, `Toggle`, `Checkbox`, `RadioGroup`, `Stepper`, `SearchBar` |
| Feedback | `Toast`, `Skeleton`, `Spinner`, `EmptyState`, `ErrorState`, `ProgressTracker` |
| Overlays | `BottomSheet`, `Modal`, `Dialog`, `ActionSheet` |
| Domain-shared | `WaitBadge`, `StatusPill`, `QRCode`, `CountdownTimer`, `ParkMap` |
| Layout | `Screen`, `ResponsiveGrid`, `SplitView` (list + map on wide screens) |

Tokens: wait colours (green < 15 m, amber 15–45 m, red > 45 m, grey paused), theme per zone, 8-pt spacing, light/dark mode, minimum touch target 44 px.

---

## 9. Navigation Map

```
Shell
├─ (auth) Welcome → Login/Signup → LinkTicket → AddFamily
└─ (tabs)
   ├─ Explore   [MFE Wait]    Map ⇄ List → RideDetail → (Book pass ↗ Passes)
   ├─ Passes    [MFE Pass]    MyPasses → Book(Ride→Slot→Confirm) → PassQR
   ├─ Dine      [MFE Dining]  Cafés → Menu → Cart → Checkout → OrderTracking
   └─ Profile   [Shell]       Family · Tickets · Settings · (AI Planner)
/ops (staff)                  Overview · Rides · Passes · Kitchen · Alerts
```
How MFEs talk to each other: they **navigate by route only** (e.g. `parkpal://passes/book?ride=thunder-loop`) and share state only through the Shell (auth, family, notifications). They never import each other directly, so each MFE stays independently deployable.
