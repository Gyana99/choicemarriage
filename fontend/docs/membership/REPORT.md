# Membership — Plans, Payment, My Plan

No backend, admin or database changes. Routes unchanged: `/subscription/plan` (public), `/subscription/payment/:plan_id`
(`CheckProfileStatusGuard`, `SuspendGuard`), `/v1/my-plan`. The Home page's plan cards (`app-plan-cards`) are untouched.

## What exists (source of truth)
- **Plans:** `getAllData` → active, non-default rows of `membership_plan`, ordered by amount (the default "Free" plan is not listed).
  In the data dump: Silver ₹200, Gold ₹500, Diamond ₹550 (10% off), Select ₹560 (10% off), Give_2_Get_20 (₹0) + default Free.
  Fields: type, name (admin note), amount, discount %, validity days, and the limits below. No tax, coupon or "unlimited" values exist.
- **Payment parameter:** `plan_id` = `membership_plan.membership_plan_id`.
- **Payment method:** manual only — a UPI QR code from the `barcode` table (image, account name, UPI ID); the member sends the
  screenshot to the team (phone / WhatsApp / e-mail from site config) — or can upload it on `/v1/upload_payment_slip`; the admin
  activates the plan (`memberController`). No gateway, no automatic activation, no payment status/history API.
- **Amount to pay:** there is no server-calculated total; the page has always shown `ceil(amount × (100 − discount) / 100)`.
  The same formula is kept (one helper, used everywhere).
- **Usage counters:** `plan_details` = what the plan granted; `edited_plan_details` = what is left (decremented by
  `planCalculationController`). **The old My Plan showed them the wrong way round** ("total out of remaining") — fixed.

## Shared pieces (`src/app/shared/pb-membership/`)
- `membership-theme.ts` — central config used by all three pages:
  - **Named themes** by plan type/name keyword (spec palette): Free/Basic slate, Silver steel blue, Gold amber, Platinum purple,
    Diamond sapphire, Premium crimson rose, Elite emerald, VIP indigo, Exclusive copper, Royal teal — each with primary,
    contrast-safe text colour (`ink`), light background and icon.
  - **Fallback themes** for other names (Select, Give_2_Get_20, future admin plans): assigned in order of plan ID (creation
    time — never array order), never reusing a theme, and skipping colours within 40° of hue of any theme already shown, so
    neighbours are clearly different. A second plan of the same type (two "Gold"s) also gets its own theme.
  - Every page computes themes from the **full plan list**, so a plan has the same colour on Plans → Payment → My Plan.
  - `planSpecs()` — the 8 specifications in a fixed order: Validity, Profile views, Photo views, Contact views, Your number shown
    to others, Messages, Chats, Horoscope views. `0` → "Not included" (grey minus), empty → "Not provided" (never "unlimited").
- `<pb-plan-card>` — themed card: icon in a water-drop disc, name + admin note, current-plan tab, price (amount after
  discount, original struck through, "x% off"), validity, all specifications, themed CTA. Rows line up across cards.
- `<pb-plan-specs>` — the specification list, reused on the payment summary and My Plan.

## Subscription Plans
- Header with crown, honest note that plans activate after payment confirmation; signed-in members see their current plan
  and days left (from the cached plan info, no extra request) with a link to My Plan.
- One themed card per plan; current plan marked and its button says "Renew plan"; ₹0 plans say "Get started".
- **Compare plans** table built from the same response (price + all 8 specs), plan-coloured headings; scrolls inside its own
  box on phones (the page never scrolls sideways), sticky feature column.
- Skeletons, error + Try again, empty state.

## Subscription Payment
- "Complete Your Membership Payment", Back to plans, the page tinted with the selected plan's theme.
- **Summary** (first on phones, sticky right column from 1024px): the same plan card (no button) + Payment summary:
  plan amount, plan discount, **Amount to pay** in the plan colour, Change plan.
- **How to pay** (existing flow, clearer): UPI/QR method card → 1 Scan and pay (QR, UPI ID with Copy) → 2 send the screenshot
  (WhatsApp with a pre-filled message naming plan and amount, phone, e-mail) or upload the payment slip → 3 team activates.
  If the QR image is missing, a clear message replaces a broken image. Security note: never asks for card numbers, PINs or OTPs.
- No "Pay" button was added: there is no gateway to call, so a button would be fake.
- Unknown / withdrawn plan IDs show "This plan is not available" with a link back to the plans.

## My Plan
- Themed current-membership card: name, Active / Expired, plan price, activated / expires on, validity, remaining days
  (never negative) with a progress bar, and Upgrade / Renew (→ `/subscription/plan`; "Upgrade membership" for Free).
- Free plan: "Unlock More with a Premium Membership" prompt. No active plan: empty state with View membership plans.
- **Usage** cards (remaining, "left of" total, used, progress bar) in category colours — only where the data is consistent.
- **What your plan includes** — the shared specification list.
- Removed: the hard-coded "Tax (0%) INR 0" row and the raw database-column table.

## Testing (mock API with the real plan rows + a second Gold and a new "Starter" plan)
- Plans: 7 cards, 7 distinct themes (closest pair 43° apart, grey Silver aside); prices/discounts/validity ("1 day") as in the
  data; "Not provided" for an empty limit; current plan marked; comparison 9 rows; rows and buttons aligned per row.
- Payment: same theme as on the Plans page (`#A21CAF` for the second Gold); ₹1,499 − 15% → ₹1,275; specs match the card;
  missing QR message; UPI copy; WhatsApp text; invalid plan → not-available state.
- My Plan: Gold theme matches Plans; 60 days left, 33% bar; usage 64 left of 100 / 36 used; Free; expired (no negative days,
  "Renew membership"); no plan; error states.
- Widths 320 / 375 / 425 / 768 / 1024 / 1440 / 1920 / 2560: no horizontal overflow; plans 1 → 2 → 3 → 4 per row; payment
  single column (summary first) below 1024px; nothing clipped.
- `ngc` type-check and production build pass.

## Not verified / notes
- Real pages with real data (not signed in inside the browser panel); mobile bottom navigation over these pages.
- `color-mix()` is used for tints (current Chrome, Edge, Safari, Firefox).
- Backend (reported, not changed): the final amount is computed in the browser and plans are activated manually; for real
  online payments the server should compute and verify the amount.
