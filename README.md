# StockLoop

**Buy, sell or swap extra stock with nearby shops.**

One shop has stock it can't sell; another shop nearby needs it today. On StockLoop, the buyer picks an area, opens a nearby shop, orders an exact quantity, and collects it once the seller confirms. Payment happens offline at pickup. StockLoop never takes money.

Built with React, TypeScript, Vite and Supabase (PostgreSQL, Auth and Row Level Security).

> **Name note:** the app was renamed from *Restock* to **StockLoop**. Some internal names still say "restock" and work as they are: the migration file names, the npm package name, the Supabase project and the Vercel project and its `restock-*.vercel.app` URL. The GitHub repository can be renamed in its GitHub settings, and GitHub redirects the old URL.

---

## Screens

| Screen | What it does |
| --- | --- |
| **Find Stock** (start screen) | Area → stores → stock and wants. On the first visit the browser is asked for its location and the nearest area (Guntur, Narasaraopet or Mothadaka) opens; the position is compared with the town centres in the browser and never sent anywhere. Area chips let you pick by hand, and the last choice is remembered. Each store card shows its type, a few items and how many it has in stock; the store page shows what it **wants** (open requests, signed-in shops only) and its stock, only for that area. Search and filter by category. **Order for Pickup** asks for a quantity, then shows a review (total, seller, pickup window) before you place the order. **Offer Swap** offers some of your own listed stock instead of paying. |
| **List Extra Stock** | List an item (name, category, condition, area, quantity, unit, price, pickup window, notes). Edit or remove your own listings only. You can't cut stock below what is already held for pickup. |
| **Request an Item** | Post a shortage (item, category, area, quantity, unit, needed-by). StockLoop shows listings from other shops with the same item name (ignoring case and extra spaces), category, unit and area, and enough available stock. Pickup windows are shown for you to read. StockLoop does **not** check them against your needed-by time. Posting a request does not place an order. |
| **My Deals** | Four tabs: **Orders to Your Shop**, **Orders You Sent**, **Ready for Pickup** and **Past Deals**. Each deal shows its status (⏳ Waiting for Seller → 📦 Held for Pickup → ✔ Picked Up, or ✖ Cancelled) and who needs to act next. Completed sales (picked-up orders you sold) are shown apart from pending orders and swaps. |

The top bar shows the StockLoop logo and name, the menu and which shop is signed in. On phones and tablets (below 1100 px wide) the menu moves into a side menu opened with the ☰ button; it also holds Create account, Sign in and Sign out. Layouts are checked at 360, 390, 768, 1024, 1100, 1280 and 1536 px wide. The sign-in and account pages (`/signin`, `/signup`, `/setup`, `/verify-mobile`, `/forgot-password`, `/reset-password`) show only the logo: no menu and no other options.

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
- Sign-in is through Supabase Auth: Google, or email and password. Passwords go straight to Supabase Auth and are never stored by StockLoop's tables or code; the Google client secret lives only in Supabase. Profiles are private, and shop pickup contacts are visible only to deal partners while a deal is open.
- The app uses only the **publishable** key. No secret or `service_role` key appears in the code or the repo.

---

## Setup

Requires **Node.js 22 LTS** (22.22+) or **24 LTS**.

### 1. Create a new Supabase project

Create a fresh project at [supabase.com](https://supabase.com) for StockLoop. Don't reuse an existing project.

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
4. `20261218000400_restock_reference_data.sql` (the first areas and the item categories)
5. `20261218000500_restock_signup_details.sql` (profiles, shop pickup contacts, and `complete_signup`)
6. `20261218000600_restock_email_and_mobile_required.sql` (every account has an email and a mobile number)
7. `20261218000700_restock_account_lookup.sql` (`account_status` for the sign-in screen; one account per email and per mobile number)
8. `20261218000800_restock_areas_location_categories.sql` (map position for each area, the **Mothadaka** area, kirana categories such as *Rice, atta & dal* and *Oil & ghee*, and `shops.is_demo`)

### 3. Load the demo data (optional, fictional)

In the SQL Editor, run `supabase/seed.sql`. It adds three fictional shops (**Mothadaka Cafe**, **Palnadu Packaging** and Brodipet Bake Supplies) and four listings:

- Palnadu Packaging, **Narasaraopet**: Takeaway boxes, 20 packs at ₹100 per pack
- Palnadu Packaging, **Guntur**: Paper cups. This one must *not* appear when you browse Narasaraopet.
- Brodipet Bake Supplies, Guntur: Cake boxes
- Mothadaka Cafe, Narasaraopet: Paper straws, used for trying swaps

The seed is test data only. These shops have no logins, so nobody can accept orders sent to them. Skip it for a real pilot.

**Sample stores with logins.** `supabase/demo/demo_stores.sql` adds 9 fictional stores, three in each area (Guntur, Narasaraopet, Mothadaka), each with an owner login (`stockloop1@demo.com` … `stockloop9@demo.com`: 1–3 Guntur, 4–6 Narasaraopet, 7–9 Mothadaka), 3 to 8 items with prices, and 1 or 2 "wants". Every name, address and phone number is made up (mobiles +91 90000 00101 … 00109). The app shows them like any other store; only the database column `shops.is_demo` marks them, so they can be removed in one step. The shared password is not in git: it is replaced by a bcrypt hash when the script is run and kept in the git-ignored `store-logins/` folder. `demo.com` addresses are never emailed. They can also sign in on the Mobile number tab with the 6-digit sign-in code. To remove them all (stores, stock, requests, deals and logins), run `supabase/demo/remove_demo_stores.sql`.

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

### Sign-in options: Google, email and password, mobile number

StockLoop offers **Continue with Google**, **email and password** (with *Forgot password?*) and **mobile number with a 6-digit code**.

**Mobile sign-in code.** No SMS is sent. Every mobile number signs in with one fixed code, `123456` by default; set `PHONE_LOGIN_CODE` (server only, in Vercel) to change it. `/api/firebase-session` checks the code on the server, finds the account with that number and opens its session. Anyone who knows the code and a shop's number can sign in as that shop, so treat the code like a shared password and switch to real SMS before the site holds real business.

**Every account has both an email and a mobile number.** What you signed in with is taken from Supabase Auth, where it is already verified. The sign-up form asks for the other one: Google and email accounts enter a mobile number, and mobile accounts enter an email address. `complete_signup` refuses to finish without both. The email typed by a mobile user isn't verified by a link. You don't need the Firebase SDK. Supabase talks to Google for you; you only give it a Google OAuth client.

**1. Google Cloud Console** ([console.cloud.google.com](https://console.cloud.google.com)). A Firebase project is also a Google Cloud project, so you can use that one or a new one.

- **Google Auth Platform → Branding:** app name *StockLoop*, your support email, your developer contact email.
- **Audience:** *External*, then **Publish app** so any Google account can sign up. (While an app is still in *Testing*, only accounts listed under *Test users* can sign in.)
- **Data Access:** the default `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile` scopes are enough.
- **Clients → Create client → Web application:**
  - *Authorized JavaScript origins:* `https://<your-app-domain>` (for example `https://restock-kappa.vercel.app`) and `http://localhost:5173`
  - *Authorized redirect URIs:* `https://<your-project-ref>.supabase.co/auth/v1/callback` (it is shown on Supabase's Google provider page)
- Copy the **Client ID** and **Client secret**. Paste them only into Supabase (next step), never into the code, chat or Vercel.

**2. Supabase Dashboard → Authentication**

- **Sign In / Providers → Google:** turn it on, paste the Client ID and Client secret, save.
- **Sign In / Providers → Email:** keep it on. *Confirm email* on means new email accounts must click a link before they can sign in. Optionally set the minimum password length to 8 to match the app.
- **Emails:** Supabase's built-in email sender is rate-limited and meant for testing. For real users, set up custom SMTP under **Authentication → Emails → SMTP Settings**.
- **Sign In / Providers → Phone:** turn it on and pick an SMS provider (Twilio, Twilio Verify, MessageBird, Vonage or Textlocal). Paste that provider's keys here in Supabase, never in the app or Vercel. Every SMS costs money. In India, plain SMS to Indian numbers usually needs DLT registration, so **Twilio Verify** (which handles that for one-time codes) is usually the simplest. Until Phone is set up, the mobile option shows "Mobile number sign-in is not switched on yet".
- **User Signups:** keep *Allow anonymous sign-ins* **off**.
- **Attack Protection:** consider turning on CAPTCHA, and check **Rate Limits** for SMS, so nobody can run up your SMS bill.
- **URL Configuration:** *Site URL* = `https://<your-app-domain>`. Under *Redirect URLs* add `https://<your-app-domain>/**`, `http://localhost:5173/**` and `http://127.0.0.1:5173/**`. For Vercel preview links, also add `https://*-<your-vercel-team-slug>.vercel.app/**`.

**3. How signing in works**

| Screen | What happens |
| --- | --- |
| **Sign in** tab (email + password) | Correct password: you're in. Refused: StockLoop checks the email with `account_status`. No account → you go to **Create account** with the email filled in. Account exists → "Wrong password". Google-only → "use Continue with Google". |
| **Mobile number** tab (beside it) | The number is checked first. No account → **Create account**. Account → enter the 6-digit code → you're in. It never creates a new login. |
| **Continue with Google** (below both) | Existing StockLoop account → you're in. New Google account → "Create your StockLoop account?" → the same form, with name and email from Google. |
| **Create account** | Full name, mobile number, email, password (twice), business name, type of business, area, full address, and the confirmation tick. Shop phone and GSTIN are optional, under *More business details*. An email or mobile that already has an account is refused. With *Confirm email* on, the details wait on the login and are saved the first time you sign in after opening the link. |
| **Verify your mobile number** | Straight after creating an account, the 6-digit code adds the number to the login so the Mobile number tab works for it. It can be skipped. |
| **Forgot password?** | Three ways: **Old password** (type the old one and a new one), **Email link**, or **Mobile code** (the 6-digit code, then choose a new password). |

`account_status` only answers one word (`none`, `password`, `google`, `mobile`, `verified`, `unverified` or `invalid`), never names or ids. It does let anyone check whether an email or number is registered, so turn on CAPTCHA and keep the auth rate limits on in Supabase.

Area and type of business are also asked because Find Stock works by area and the database requires the type.

**Privacy:** shop name, area and type are public because they show on listings. The pickup address and phone are visible only to your own shop and to a shop you have a **waiting or held** deal with, and they are hidden again once the deal is finished. Your profile (name and mobile) is visible only to you.

---

## 60-second demo

You need two accounts (two shops): any mix of Google and email sign-ups.

0. **Seller:** sign up with the first account as a shop in **Narasaraopet**. Under **List Extra Stock**, list *Takeaway boxes*, category Packaging, **20** packs at **₹100**. Sign out.
1. **Buyer:** sign up with the second account as another Narasaraopet shop. The header shows *Signed in as <your shop>*.
2. **Find Stock** → Area **Narasaraopet** → open the seller's shop. Its *Takeaway boxes, 20 packs, ₹100 per pack* appears, and only its Narasaraopet stock.
3. Tap **Order for Pickup**, enter **8**, then **Review order**. The total is **₹800**, with the pickup window shown. Tap **Place order**.
4. **My Deals → Orders You Sent** shows ⏳ *Waiting for Seller · Next: <seller>*, with the seller's pickup address and phone.
5. **Sign out**, then sign in with the seller's account. **My Deals → Orders to Your Shop** shows *Next: you*. Tap **Accept and hold stock**.
6. **Find Stock → Narasaraopet → <seller>** now shows **12 packs** available.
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

Without `TEST_DATABASE_URL`, the 39 database tests are **skipped** and the run prints a warning.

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
- Request an Item matching

### Browser check (optional)

`npm run check:browser` checks the home page (logo and name in the top bar, the location picks the nearest area, areas can be chosen by hand, the sign-in page has no menu), creates an account with email and password (confirm email, then mobile verification with the code), checks a wrong password, an unknown email and an unknown mobile number (both go to Create account), signs in with the mobile code (including a wrong code), resets the password with the old password and with a mobile code, creates an account through Google (including a mobile number that is already taken), then runs the 60-second demo in Chromium at desktop (1280 px) and phone (iPhone 13) sizes. It uses the same throwaway local database plus a **local-only** stand-in for Supabase's Auth and REST endpoints (`scripts/e2e/local-supabase.mjs`). Its local test page plays Google's part, with a real PKCE code exchange. Each request runs as the caller's database role, so RLS and the real functions decide every action. It needs `TEST_DATABASE_URL` and Playwright with Chromium installed (`npm i -g playwright && npx playwright install chromium`).

---

## Project layout

```
supabase/migrations/   versioned SQL: schema, RLS, inventory functions
supabase/seed.sql      fictional demo data (kept separate from the migrations)
src/lib/               Supabase client, API calls, formatting, deal grouping
src/pages/             Find Stock, List Extra Stock, Request an Item, My Deals, sign-in, shop setup
tests/unit/            pure logic tests
tests/db/              database rule tests and the local Supabase stand-in
scripts/e2e/           optional browser check
```

---

## Future scope (not in this build)

- **Pilot:** start with packaging shops in one town.
- **Key metric:** of the orders that sellers accept, how many actually get picked up.
- Later: shop verification, notifications (SMS or WhatsApp when an order arrives or is accepted), pickup codes, no-show handling (for example, auto-release holds after the pickup window), bulk uploads, online payments, and delivery.

## Shopping features

- **Your area** button at the top: found from your location, or picked in *Choose your area* (search box, area list, *Use my current location*). Once an area is chosen the welcome panel goes away; it only shows when no area is chosen.
- **Search and categories** across every store in the area, then a store's stock and what it wants.
- **Saved items** (heart on any item), **Cart** (items from several stores; *Place orders* sends one order per item; pay each store at pickup), **My account** (edit your name and business details, see how you sign in, sign out), **Contact us** (messages are stored in `support_messages`; read them in the Supabase dashboard, Table editor). Migration `0009` adds these; `0010` adds `find_login()` for Firebase sign-in.

## AI stock search (Gemini)

Choose an area and tap **Ask AI for Stock**. Signed-in shops ask in their own words, in English, Telugu or a mix ("nune 5 litres", "10 kg sona masoori rice"). Gemini only turns the question into a search (item, quantity, unit); the stock is then read from StockLoop with the shop's own sign-in. Results show price, stock and **Add to cart**. The assistant cannot place or change orders.

- Server-only variable: `GEMINI_API_KEY` (never with a `VITE_` prefix). Local: `.env.local`. Vercel: Project → Settings → Environment Variables.
- Model: `gemini-3.5-flash-lite` by default, with `gemini-3.1-flash-lite` as a fallback (each answers in about 2–10 s). `gemini-3.8-flash` was tested and takes minutes per answer, so do not set it as `GEMINI_MODEL`.
- Only the question text goes to Google. Limit: 8 questions per shop per minute per server instance.

## Firebase sign-in (Google and mobile OTP)

With Firebase set up, *Continue with Google* signs in through Firebase, and Supabase stays the database. (The *Mobile number* tab uses the fixed sign-in code above, not Firebase.) The browser signs in with Firebase, then `/api/firebase-session` checks the Firebase token against Google's keys and opens the StockLoop session. Without the Firebase settings the app falls back to Supabase's own Google and SMS sign-in.

1. [console.firebase.google.com](https://console.firebase.google.com) → *Add project* (name it StockLoop).
2. *Build → Authentication → Get started → Sign-in method*: turn on **Google**.
3. *Authentication → Settings → Authorized domains*: add `stock-loop.vercel.app` (and `localhost` is there already).
4. *Project settings → General → Your apps → Web (</>)*: register the app and copy `apiKey`, `authDomain`, `projectId`, `appId` into `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` (these are public web settings).
5. Supabase → *Project settings → API keys* → copy the **secret** key into the server-only variable `SUPABASE_SECRET_KEY` (Vercel env vars and `.env.local` only; never `VITE_`, never in a commit).
6. Google's account chooser shows "to continue to *&lt;authDomain&gt;*". To show your own site, set the OAuth consent screen app name to StockLoop (Google Cloud console → APIs & Services → OAuth consent screen) and, optionally, serve Firebase's sign-in helper from your domain (Firebase docs: "Best practices for using signInWithRedirect", option 3) and set `VITE_FIREBASE_AUTH_DOMAIN=stock-loop.vercel.app`.
7. Redeploy on Vercel.



## Order emails and pickup code

- When a shop places an order or swap, the buyer gets "Your order is placed – waiting for the seller" and the seller gets "New order".
- When the seller accepts, the buyer gets the seller's mobile number, pickup address and a **4-digit pickup code**. The code is also shown on the buyer's My Deals page.
- At pickup the seller types the buyer's code in My Deals to mark it collected. A wrong code is refused.
- Declines, cancellations and completed pickups are emailed too. Each email is sent once (`deal_emails`).
- Emails are sent by `api/deal-email.ts`; every step (placed, accepted, declined, cancelled, picked up) emails both the buyer and the seller. Choose the service in Vercel settings (server only), and switch any time: **Gmail** with `GMAIL_USER` + `GMAIL_APP_PASSWORD` (a Google app password; reaches any address, no domain, about 500 a day); **any SMTP service** with `SMTP_USER` and `SMTP_PASS` (a Gmail address needs nothing else; other services also set `SMTP_HOST`, `SMTP_PORT` and `EMAIL_FROM`); or **Resend** with `RESEND_API_KEY` (without a verified domain it only delivers to your own Resend address). `EMAIL_PROVIDER` (`gmail`, `smtp` or `resend`) forces one; otherwise the first one set up is used, in that order. Test-store addresses (`@example.com`, `@demo.com`) are skipped.
