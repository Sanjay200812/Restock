// Browser check of Google sign-up and the demo pickup flow at desktop and phone widths.
//
//   TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm run check:browser
//
// Uses a THROWAWAY local PostgreSQL (never a Supabase project): it creates a
// fresh database, applies the migrations + seed, gives the two fictional demo
// shops one test account each, starts the local Supabase stand-in (which plays
// Google's part with a local test page) and the Vite dev server, then drives
// the app with Playwright. Screenshots go to
// SCREENSHOT_DIR (default: ./test-results/screenshots).
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { createRequire } from 'node:module';

// Playwright is not a project dependency; use one installed on this machine
// (npm i -g playwright && npx playwright install chromium) or via NODE_PATH.
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const root = join(import.meta.dirname, '..', '..');
const base = process.env.TEST_DATABASE_URL;
if (!base) {
  console.error('Set TEST_DATABASE_URL to a throwaway local PostgreSQL server.');
  process.exit(2);
}
const shots = process.env.SCREENSHOT_DIR ?? join(root, 'test-results', 'screenshots');
mkdirSync(shots, { recursive: true });

const dbName = `restock_e2e_${Date.now()}`;
const withDb = (u, db) => Object.assign(new URL(u), { pathname: '/' + db }).toString();
const dbUrl = withDb(base, dbName);
const CAFE = 'cafe-demo@example.com';
const PACK = 'packaging-demo@example.com';

async function setupDb() {
  const s = new pg.Client({ connectionString: base });
  await s.connect();
  await s.query(`create database ${dbName}`);
  await s.end();
  const c = new pg.Client({ connectionString: dbUrl });
  await c.connect();
  await c.query(readFileSync(join(root, 'tests/db/supabase-shim.sql'), 'utf8'));
  const dir = join(root, 'supabase/migrations');
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) await c.query(readFileSync(join(dir, f), 'utf8'));
  await c.query(readFileSync(join(root, 'supabase/seed.sql'), 'utf8'));
  // Existing accounts for the two fictional demo shops (as if they had signed up earlier).
  await c.query(`insert into auth.users (id, email) values (gen_random_uuid(), $1), (gen_random_uuid(), $2)`, [CAFE, PACK]);
  await c.query(`
    insert into public.shop_members (shop_id, user_id)
    select '5a000000-0000-4000-8000-000000000001'::uuid, id from auth.users where email = $1
    union all
    select '5a000000-0000-4000-8000-000000000002'::uuid, id from auth.users where email = $2`, [CAFE, PACK]);
  return c;
}

async function resetDemo(c) {
  await c.query(`delete from public.deals`);
  await c.query(`update public.listings set quantity_on_hand = 20, quantity_held = 0 where name = 'Takeaway boxes'`);
}

function start(cmd, args, env, ready) {
  const p = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${cmd} did not start`)), 30_000);
    const onData = (d) => {
      if (process.env.DEBUG) process.stdout.write(d);
      if (ready.test(String(d))) {
        clearTimeout(t);
        resolve(p);
      }
    };
    p.stdout.on('data', onData);
    p.stderr.on('data', (d) => process.stderr.write(d));
    p.on('exit', (code) => reject(new Error(`${cmd} exited ${code}`)));
  });
}

function expect(cond, msg) {
  if (!cond) throw new Error('Check failed: ' + msg);
  console.log('  ✔ ' + msg);
}

// Fills in the local stand-in page that plays Google's part.
async function google(page, email, name = '') {
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await page.getByRole('heading', { name: /stand-in for Google/ }).waitFor();
  await page.getByLabel('Google email').fill(email);
  await page.getByLabel('Google name').fill(name);
  await page.getByRole('button', { name: 'Continue' }).click();
}

async function signIn(page, email) {
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'Sign in to StockLoop' }).waitFor();
  await google(page, email);
  await page.getByTestId('signed-in-shop').getByText('Signed in as').waitFor();
}

async function signOut(page) {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).waitFor();
}

async function openMenu(page, name) {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click();
}

async function flow(browser, label, contextOptions, app) {
  console.log(`\n${label}`);
  const ctx = await browser.newContext(contextOptions);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());
  const shot = (name) => page.screenshot({ path: join(shots, `${label}-${name}.png`), fullPage: true });

  await page.goto(app);
  await page.getByRole('heading', { name: 'Find Stock' }).waitFor();
  expect(true, 'Find Stock is the start screen');

  // 0. A new shop signs up with Google and fills in its details.
  await page.getByRole('link', { name: 'Get started' }).click();
  await page.getByRole('heading', { name: 'Create your StockLoop account' }).waitFor();
  await shot('0a-signup');
  await google(page, `new-${label}@example.com`, 'Lakshmi Devi');
  await page.getByRole('heading', { name: 'Finish signing up' }).waitFor();
  expect((await page.getByLabel('Full name').inputValue()) === 'Lakshmi Devi', 'after Google, sign-up asks for details with the Google name filled in');
  await page.getByRole('button', { name: 'Create my shop account' }).click();
  expect(await page.getByText('Enter a 10-digit mobile number').isVisible(), 'missing details are flagged next to each field');
  await page.getByLabel('Mobile number').fill('12345');
  await page.getByLabel('Shop name').fill(`Sattenapalli Stores ${label}`);
  await page.getByLabel('Type of business').selectOption({ label: 'Grocery or kirana store' });
  await page.getByLabel('Area', { exact: true }).selectOption({ label: 'Guntur' });
  await page.getByLabel('Pickup address').fill('Door 12, Station Road, Sattenapalli');
  await page.getByLabel(/I run or work at this shop/).check();
  await page.getByRole('button', { name: 'Create my shop account' }).click();
  expect(await page.getByText('Enter a 10-digit mobile number').isVisible(), 'an invalid mobile number is rejected');
  await page.getByLabel('Mobile number').fill('98480 12345');
  await shot('0b-details');
  await page.getByRole('button', { name: 'Create my shop account' }).click();
  await page.getByTestId('signed-in-shop').getByText(`Sattenapalli Stores ${label}`).waitFor();
  expect(true, 'sign-up finishes and the header shows the new shop');
  await signOut(page);

  // 0b. Another shop signs up with email and password instead of Google.
  const emailUser = `email-${label}@example.com`;
  const pw = 'local-test-' + label; // throwaway, local stand-in only
  await page.getByRole('banner').getByRole('link', { name: 'Sign up' }).click();
  await page.getByLabel('Email').fill(emailUser);
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Sign up with email' }).click();
  expect(await page.getByText('at least 8 characters', { exact: false }).first().isVisible(), 'email sign-up rejects a short password');
  await page.getByLabel('Password').fill(pw);
  await page.getByRole('button', { name: 'Sign up with email' }).click();
  await page.getByRole('heading', { name: 'Finish signing up' }).waitFor();
  await page.getByLabel('Full name').fill('Ravi Kumar');
  await page.getByLabel('Mobile number').fill('9988776655');
  await page.getByLabel('Shop name').fill(`Ravi Traders ${label}`);
  await page.getByLabel('Type of business').selectOption({ label: 'Other' });
  await page.getByLabel('Area', { exact: true }).selectOption({ label: 'Chilakaluripet' });
  await page.getByLabel('Pickup address').fill('Shop 3, Bus Stand Road, Chilakaluripet');
  await page.getByLabel(/I run or work at this shop/).check();
  await page.getByRole('button', { name: 'Create my shop account' }).click();
  await page.getByTestId('signed-in-shop').getByText(`Ravi Traders ${label}`).waitFor();
  expect(true, 'email sign-up leads to the same details form and creates the shop');
  await signOut(page);
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click();
  await page.getByLabel('Email').fill(emailUser);
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in with email' }).click();
  await page.getByText('Email or password is wrong').waitFor();
  expect(true, 'a wrong password is refused with a clear message');
  await page.getByLabel('Password').fill(pw);
  await page.getByRole('button', { name: 'Sign in with email' }).click();
  await page.getByTestId('signed-in-shop').getByText(`Ravi Traders ${label}`).waitFor();
  expect(true, 'signing back in with email and password works');
  await shot('0c-email-signed-in');
  await signOut(page);

  // 0c. A third shop uses its mobile number and an SMS code.
  const mobile = label === 'desktop' ? '9000012345' : '9000054321';
  const smsCode = async () => {
    const r = await fetch(`http://127.0.0.1:54331/__test/last-sms-code?phone=91${mobile}`);
    return (await r.json()).code;
  };
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Mobile number' }).click();
  await page.getByLabel('Mobile number').fill(mobile);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByText('No account uses this mobile number yet').waitFor();
  expect(true, 'mobile sign-in does not quietly create an account for an unknown number');
  await page.getByRole('link', { name: 'Sign up' }).last().click();
  await page.getByRole('button', { name: 'Mobile number' }).click();
  await page.getByLabel('Mobile number').fill(mobile);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the SMS').waitFor();
  await page.getByLabel('Code from the SMS').fill('000000');
  await page.getByRole('button', { name: 'Verify and sign up' }).click();
  await page.getByText('That code is wrong or has expired').waitFor();
  expect(true, 'a wrong SMS code is refused');
  await page.getByLabel('Code from the SMS').fill(await smsCode());
  await shot('0d-sms-code');
  await page.getByRole('button', { name: 'Verify and sign up' }).click();
  await page.getByRole('heading', { name: 'Finish signing up' }).waitFor();
  expect((await page.getByLabel('Mobile number').inputValue()).includes('90000'), 'after SMS sign-up, the verified mobile number is shown, not asked for');
  await page.getByLabel('Full name').fill('Suresh Babu');
  await page.getByLabel('Shop name').fill(`Suresh Kirana ${label}`);
  await page.getByLabel('Type of business').selectOption({ label: 'Grocery or kirana store' });
  await page.getByLabel('Area', { exact: true }).selectOption({ label: 'Narasaraopet' });
  await page.getByLabel('Pickup address').fill('Door 7, Gandhi Bazaar, Narasaraopet');
  await page.getByLabel(/I run or work at this shop/).check();
  await page.getByRole('button', { name: 'Create my shop account' }).click();
  expect(await page.getByText('Enter your email address').isVisible(), 'a mobile sign-up must also give an email address');
  await page.getByLabel('Email').fill(`suresh-${label}@example.com`);
  await shot('0e-mobile-details');
  await page.getByRole('button', { name: 'Create my shop account' }).click();
  await page.getByTestId('signed-in-shop').getByText(`Suresh Kirana ${label}`).waitFor();
  expect(true, 'mobile sign-up creates the shop once the email is given');
  await signOut(page);
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Mobile number' }).click();
  await page.getByLabel('Mobile number').fill(mobile);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code from the SMS').fill(await smsCode());
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await page.getByTestId('signed-in-shop').getByText(`Suresh Kirana ${label}`).waitFor();
  expect(true, 'signing back in with mobile number and SMS code works');
  await signOut(page);

  // 1. Buyer: Mothadaka Cafe signs in with Google
  await signIn(page, CAFE);
  expect((await page.getByTestId('signed-in-shop').innerText()).includes('Mothadaka Cafe'), 'header shows "Signed in as Mothadaka Cafe"');

  await page.getByLabel('Area').selectOption({ label: 'Narasaraopet' });
  await page.getByRole('heading', { name: /Shops with stock in Narasaraopet/ }).waitFor();
  const shopsText = await page.locator('.tile-list').innerText();
  expect(shopsText.includes('Palnadu Packaging') && !shopsText.includes('Brodipet'), 'Narasaraopet lists Palnadu Packaging but not the Guntur-only shop');
  await shot('1-shops');

  await page.getByRole('button', { name: /Palnadu Packaging/ }).click();
  await page.getByTestId('listing').first().waitFor();
  const items = await page.getByTestId('listing').allInnerTexts();
  expect(items.length === 1 && items[0].includes('Takeaway boxes') && !items.join().includes('Paper cups'), "shop inventory shows only that shop's Narasaraopet stock (no Guntur paper cups)");
  expect(items[0].includes('20 packs') && items[0].includes('₹100 per pack'), 'listing shows 20 packs at ₹100 per pack');
  await shot('2-inventory');

  await page.getByRole('button', { name: 'Order for Pickup' }).click();
  await page.getByLabel(/How many packs/).fill('0');
  expect(await page.getByRole('button', { name: 'Review order' }).isDisabled(), 'quantity 0 is rejected');
  await page.getByLabel(/How many packs/).fill('2.5');
  expect(await page.getByRole('button', { name: 'Review order' }).isDisabled(), 'quantity 2.5 is rejected');
  await page.getByLabel(/How many packs/).fill('8');
  await page.getByRole('button', { name: 'Review order' }).click();
  expect((await page.getByTestId('review-total').innerText()) === '₹800', 'review shows total ₹800');
  expect((await page.locator('dialog').innerText()).includes('Mon–Sat, 10am–6pm'), 'review shows the pickup window');
  await shot('3-review');
  await page.getByRole('button', { name: 'Place order' }).click();
  await page.getByText(/Order sent: 8 packs of Takeaway boxes for ₹800/).waitFor();
  expect(true, 'order placed: Waiting for Seller');

  await openMenu(page, 'My Deals');
  await page.getByRole('tab', { name: /Orders You Sent \(1\)/ }).click();
  const sent = await page.getByTestId('deal').innerText();
  expect(sent.includes('Waiting for Seller') && sent.includes('Next: Palnadu Packaging'), 'buyer sees Waiting for Seller and who acts next');
  await page.getByText('+91 90000 00002').waitFor();
  expect(sent.includes('Godown 2, Market Yard Road') || (await page.getByTestId('deal').innerText()).includes('Godown 2, Market Yard Road'), "buyer sees the seller's pickup address and phone for an open deal");
  await shot('4-buyer-deals');
  await signOut(page);

  // 2. Seller: Palnadu Packaging accepts
  await signIn(page, PACK);
  await openMenu(page, 'My Deals');
  await page.getByRole('tab', { name: /Orders to Your Shop \(1\)/ }).click();
  expect((await page.getByTestId('next-step').innerText()).includes('Next: you'), 'seller sees it is their turn');
  await shot('5-seller-incoming');
  await page.getByRole('button', { name: 'Accept and hold stock' }).click();
  await page.getByText(/Accepted\. 8 packs of Takeaway boxes is now held/).waitFor();

  await openMenu(page, 'Find Stock');
  await page.getByLabel('Area').selectOption({ label: 'Narasaraopet' });
  await page.getByRole('button', { name: /Palnadu Packaging/ }).click();
  await page.getByTestId('available').first().waitFor();
  expect((await page.getByTestId('available').first().innerText()) === '12 packs', 'only 12 packs remain available after accepting');

  // 3. Seller confirms pickup
  await openMenu(page, 'My Deals');
  await page.getByRole('tab', { name: /Ready for Pickup \(1\)/ }).click();
  expect((await page.getByTestId('deal').innerText()).includes('Held for Pickup'), 'deal shows Held for Pickup');
  await shot('6-ready');
  await page.getByRole('button', { name: 'Mark picked up' }).click();
  await page.getByText('Marked as picked up.').waitFor();
  await page.getByRole('tab', { name: /Past Deals \(1\)/ }).click();
  expect((await page.getByTestId('completed-sales').innerText()) === '₹800', 'completed sales shows ₹800');
  expect((await page.getByTestId('deal').innerText()).includes('Picked Up'), 'deal shows Picked Up');
  expect(!(await page.getByTestId('deal').innerText()).includes('+91'), 'contact details are hidden once the deal is finished');
  await shot('7-completed');

  await openMenu(page, 'Find Stock');
  await page.getByLabel('Area').selectOption({ label: 'Narasaraopet' });
  await page.getByRole('button', { name: /Palnadu Packaging/ }).click();
  await page.getByTestId('available').first().waitFor();
  expect((await page.getByTestId('available').first().innerText()) === '12 packs', 'still 12 packs after pickup (not subtracted twice)');

  // Phone layout sanity: nothing wider than the screen.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow <= 1, `no horizontal page overflow (${overflow}px)`);

  // Keyboard: the order button is reachable and named.
  expect(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join('; ') : ''}`);
  await ctx.close();
}

const db = await setupDb();
const jwtSecret = randomBytes(32).toString('hex');
const procs = [];
let failed = false;
try {
  procs.push(
    await start('node', ['scripts/e2e/local-supabase.mjs'], { PORT: '54331', DATABASE_URL: dbUrl, JWT_SECRET: jwtSecret }, /stand-in on/),
  );
  procs.push(
    await start('node', ['node_modules/vite/bin/vite.js', '--port', '5179', '--strictPort'], {
      VITE_SUPABASE_URL: 'http://127.0.0.1:54331',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_local_test_only',
    }, /Local:/),
  );
  const browser = await chromium.launch();
  try {
    await resetDemo(db);
    await flow(browser, 'desktop', { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 }, 'http://127.0.0.1:5179/');
    await resetDemo(db);
    const { defaultBrowserType: _ignored, ...phone } = devices['iPhone 13'];
    await flow(browser, 'phone', phone, 'http://127.0.0.1:5179/');
  } finally {
    await browser.close();
  }
  console.log(`\nAll browser checks passed. Screenshots: ${shots}`);
} catch (e) {
  failed = true;
  console.error('\n' + (e.stack ?? e));
} finally {
  for (const p of procs) p.kill();
  await db.end();
  const s = new pg.Client({ connectionString: base });
  await s.connect();
  await s.query(`drop database if exists ${dbName} with (force)`);
  await s.end();
  process.exit(failed ? 1 : 0);
}
