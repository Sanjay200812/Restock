# StockLoop roadmap (not built yet)

These are written down so they are not lost. None of them is in the app today.
StockLoop stays pay-at-pickup: no online payments, no delivery and no extra AI screens.

## 1. Split a shortage between shops
A request for 20 packs could be filled by two shops (12 + 8). Today the buyer
chooses one offer and an offer can be for part of the quantity. Next step: let the
buyer choose several offers on one request, each becoming its own normal order,
with the request closing only when the chosen offers add up to the quantity.
Each order would still be rechecked (price, stock, deadline) on its own.

## 2. Batch and expiry details for packaged stock
Optional batch number and best-before date on a listing, shown to buyers, and a
warning when the date is near. Listings past their date would be hidden from
search automatically.

## 3. Weekly seller summary and CSV tools
A weekly email per shop: sales picked up, orders declined or expired, stock that
did not move. A CSV download of deals, and a CSV upload to add or update many
listings at once (with a preview before anything is saved).

## 4. Staff roles and an activity log
`shop_members.role` already has `owner` and `staff`. Next step: staff can accept
orders and confirm pickups but cannot change prices or remove listings, and every
change (who, what, when) is written to an activity log the owner can read.

## Also worth doing
- **Scheduled release of expired holds.** Today an overdue hold is released the
  next time any signed-in shop opens My Deals or a store page
  (`expire_overdue_holds()`, safe to call any time). A scheduled job (for example
  Supabase `pg_cron` every 10 minutes) would release it on time even when nobody
  is using the app.
- **Reminder email before a collect-by time.** The app shows the reminder; an
  email or SMS would need the same scheduled job.
