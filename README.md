# Restock

**Buy, sell or swap extra stock with nearby shops.**

One shop has stock it can't sell; another shop nearby needs it today. On Restock, the buyer picks an area, opens a nearby shop, orders an exact quantity, and collects it once the seller confirms. Payment happens offline at pickup. Restock never takes money.

Built with React, TypeScript, Vite and Supabase (PostgreSQL, Auth and Row Level Security).

---

## Screens

| Screen | What it does |
| --- | --- |
| **Find Stock** (start screen) | Choose an area, then a shop with listings there, then see only that shop's stock in that area. Search and filter by category. **Order for Pickup** asks for a quantity, then shows a review (total, seller, pickup window) before you place the order. **Offer Swap** offers some of your own listed stock instead of paying. |
| **List Extra Stock** | List an item (name, category, condition, area, quantity, unit, price, pickup window, notes). Edit or remove your own listings only. You can't cut stock below what is already held for pickup. |
| **Ask for Stock** | Post a shortage (item, category, area, quantity, unit, needed-by). Restock shows listings from other shops with the same item name (ignoring case and extra spaces), category, unit and area, and enough available stock. Pickup windows are shown for you to read. Restock does **not** check them against your needed-by time. Posting a request does not place an order. |
| **My Deals** | Four tabs: **Orders to Your Shop**, **Orders You Sent**, **Ready for Pickup** and **Past Deals**. Each deal shows its status (⏳ Waiting for Seller → 📦 Held for Pickup → ✔ Picked Up, or ✖ Cancelled) and who needs to act next. Completed sales (picked-up orders you sold) are shown apart from pending orders and swaps. |

The header always shows which shop is signed in. Each login belongs to exactly one shop, so there is no shop switcher.

## How stock works

Each listing has three numbers:

- **on hand**: units the seller still physically has
- **held**: units promised to accepted deals that are waiting for pickup
- **available** = on hand − held. This is what buyers can order.

| Event | Effect |
| --- | --- |
| Order placed (Waiting for Seller) | Nothing is held. |
| Seller accepts (Held for Pickup) | In one transaction: lock the deal and the listing(s), recheck stock, add to **held**, set the status. For a swap, both listings are held together, or neither is. |
| Seller marks Picked Up | **on hand** and **held** both drop by the quantity, so **available** does not drop a second time. |
| Either shop cancels a held deal | **held** is released once. The deal row is locked and its status checked first, so a second cancel fails. |
| Picked-up deal | Can't be cancelled. |

A check constraint (`held ≤ on hand`) is a final guard against overselling.

## Security model

- All writes go through database functions (`place_order`, `accept_deal`, `create_listing`, …). The browser roles have **no** direct insert, update or delete rights on any table.
- Each function finds the caller's shop from `auth.uid()` and their row in `shop_members`. The browser never sends an "act as shop X" ID.
- Prices and totals are read from the database when an order is placed and saved on the deal. The browser can't send a price.
- Quantities must be positive whole numbers. Shops can't order or swap with their own listings. Only the seller can accept, decline or mark pickup. Either shop in the deal can cancel before pickup.
- RLS: anyone can browse areas, shops and active listings. Only signed-in users can see open stock requests. A deal is visible only to members of its buyer and seller shops. Users can see only their own membership.
- The app uses only the **publishable** key. No secret or `service_role` key appears in the code or the repo.

---

## Setup

Requires **Node.js 22 LTS** (22.22+) or **24 LTS**.

### 1. Create a new Supabase project

Create a fresh project at [supabase.com](https://supabase.com) for Restock. Don't reuse an existing project.

### 2. Apply the migrations

The migrations are in `supabase/migrations/` and must run in filename order. Use either option.

**Option A: Supabase CLI**

```bash
npx supabase login
npx supabase init                 # only creates supabase/config.toml; keeps the migrations
npx supabase link --project-ref <your-project-ref>
npx supabase db push            # applies supabase/migrations/*
```

**Option B: Dashboard**

Open **SQL Editor** and paste and run each file in order:

1. `20261218000100_restock_schema.sql`
2. `20261218000200_restock_security.sql`
3. `20261218000300_restock_functions.sql`
4. `20261218000400_restock_reference_data.sql` (the areas Narasaraopet, Guntur and Chilakaluripet, and the item categories)

### 3. Load the demo data (optional, fictional)

In the SQL Editor, run `supabase/seed.sql`. It adds three fictional shops (**Mothadaka Cafe**, **Palnadu Packaging** and Brodipet Bake Supplies) and four listings:

- Palnadu Packaging, **Narasaraopet**: Takeaway boxes, 20 packs at ₹100 per pack
- Palnadu Packaging, **Guntur**: Paper cups. This one must *not* appear when you browse Narasaraopet.
- Brodipet Bake Supplies, Guntur: Cake boxes
- Mothadaka Cafe, Narasaraopet: Paper straws, used for trying swaps

The seed is test data only. Skip it for a real pilot.

### 4. Set the environment variables

Copy `.env.example` to **`.env.local`** in the project folder. It is git-ignored. Fill in:

```
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Both values are in **Supabase Dashboard → Project Settings → API Keys / Data API**. Use only the **publishable** key. Never put the secret or `service_role` key in this app or in chat.

### 5. Run it

```bash
npm install
npm run dev        # http://127.0.0.1:5173
```

### Hosting on Vercel (private preview)

`vercel.json` sets the Vite build and sends every page path to `index.html`, so links like `/deals` work after a refresh.

The build reads the Supabase URL and publishable key from the first name it finds:

| Value | Names tried, in order |
| --- | --- |
| URL | `VITE_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_URL` |
| Publishable key | `VITE_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_PUBLISHABLE_KEY` |

So the Supabase ↔ Vercel integration works as is. Or set the two `VITE_` names yourself in **Vercel → Project → Settings → Environment Variables**. The build stops if the key isn't an `sb_publishable_...` key, and it never reads the secret, `service_role`, JWT or Postgres variables.

This app doesn't need those privileged variables in Vercel at all. If the integration added them (`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWT_SECRET`, `POSTGRES_*`), you can delete them there.

Keep **Settings → Deployment Protection → Vercel Authentication** on until you're ready to go public.

### Two demo logins (no passwords in git)

1. In **Authentication → Users → Add user → Create new user**, create two users, for example `cafe-demo@example.com` and `packaging-demo@example.com`. Choose your own passwords and tick *Auto Confirm User*. The passwords stay in Supabase and in your password manager only.
2. Open `supabase/demo/link_demo_users.sql`. If you used different emails, change the two emails in it. Then run it in the SQL Editor. It links the first email to Mothadaka Cafe and the second to Palnadu Packaging, then prints both links so you can check them.

Real (non-demo) shops sign up in the app with **Create an account**, then **Set up your shop**. If email confirmation is on in your project, they must confirm their email first.

---

## 60-second demo

1. **Sign in** as the cafe login. The header shows *Signed in as Mothadaka Cafe*.
2. **Find Stock** → Area **Narasaraopet** → you'll see Palnadu Packaging and Mothadaka Cafe, but not the Guntur-only shop → open **Palnadu Packaging**. Only *Takeaway boxes, 20 packs, ₹100 per pack* appears; the Guntur paper cups don't.
3. Tap **Order for Pickup**, enter **8**, then **Review order**. The total is **₹800**, with the pickup window shown. Tap **Place order**.
4. **My Deals → Orders You Sent** shows ⏳ *Waiting for Seller · Next: Palnadu Packaging*.
5. **Sign out** and sign in as the packaging login. **My Deals → Orders to Your Shop** shows *Next: you*. Tap **Accept and hold stock**.
6. **Find Stock → Narasaraopet → Palnadu Packaging** now shows **12 packs** available.
7. **My Deals → Ready for Pickup** → **Mark picked up**. **Past Deals** shows *Completed sales* **₹800**. Stock is still 12 packs.

---

## Tests

```bash
npm test           # unit tests + database rule tests (if TEST_DATABASE_URL is set)
npm run build      # type-check and production build
```

### Running the database tests

The database tests run the real migrations and seed on a **throwaway local PostgreSQL** (14+), using a small stand-in for Supabase's `auth` schema and roles (`tests/db/supabase-shim.sql`). Each run creates a temporary database and drops it afterwards. **Never point this at a Supabase project.**

```bash
TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm test
```

Without `TEST_DATABASE_URL`, the 31 database tests are **skipped** and the run prints a warning.

They cover:

- area and shop filtering
- the full ₹800 pickup
- price taken from the database
- cancellation restoring stock exactly once, including two cancels at the same moment
- decline rules
- swaps: both sides held together or neither, released on cancel, moved on pickup
- simultaneous acceptance: two accepts racing for the same stock, the same deal accepted twice, six accepts at once on one listing
- invalid quantities (0, negative, 2.5, text, null, too many) and invalid prices
- shops ordering their own listings
- edits that would go below held stock
- access between shops: who can see and act on deals, blocked direct table writes, signed-out users and users with no shop
- Ask for Stock matching

### Browser check (optional)

`npm run check:browser` runs the 60-second demo in Chromium at desktop (1280 px) and phone (iPhone 13) sizes. It uses the same throwaway local database plus a **local-only** stand-in for Supabase's Auth and REST endpoints (`scripts/e2e/local-supabase.mjs`). Each request runs as the caller's database role, so RLS and the real functions decide every action. It needs `TEST_DATABASE_URL` and Playwright with Chromium installed (`npm i -g playwright && npx playwright install chromium`).

---

## Project layout

```
supabase/migrations/   versioned SQL: schema, RLS, inventory functions
supabase/seed.sql      fictional demo data (kept separate from the migrations)
supabase/demo/         link_demo_users.sql for the two demo logins
src/lib/               Supabase client, API calls, formatting, deal grouping
src/pages/             Find Stock, List Extra Stock, Ask for Stock, My Deals, sign-in, shop setup
tests/unit/            pure logic tests
tests/db/              database rule tests and the local Supabase stand-in
scripts/e2e/           optional browser check
```

---

## Future scope (not in this build)

- **Pilot:** start with packaging shops in one town.
- **Key metric:** of the orders that sellers accept, how many actually get picked up.
- Later: shop verification, notifications (SMS or WhatsApp when an order arrives or is accepted), pickup codes, no-show handling (for example, auto-release holds after the pickup window), bulk uploads, online payments, and delivery.
