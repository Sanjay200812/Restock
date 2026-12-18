import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { isConfigured } from './lib/supabase';
import { useSession } from './lib/session';
import { useReveal, useScrolled } from './lib/useReveal';
import type { Shop } from './lib/types';
import { Empty, Loading } from './components/ui';
import { Logo } from './components/Logo';
import FindStock from './pages/FindStock';
import ListStock from './pages/ListStock';
import AskForStock from './pages/AskForStock';
import MyDeals from './pages/MyDeals';
import SignIn from './pages/SignIn';
import SignUp from './pages/SignUp';
import VerifyMobile from './pages/VerifyMobile';
import ForgotPassword from './pages/ForgotPassword';
import SetupShop from './pages/SetupShop';
import ResetPassword from './pages/ResetPassword';

/** Sign-in and account pages show only the logo: no menu, no other options. */
const AUTH_PAGES = ['/signin', '/signup', '/setup', '/verify-mobile', '/forgot-password', '/reset-password'];

export default function App() {
  const { pathname } = useLocation();
  useReveal();
  useScrolled();
  if (!isConfigured) return <NotConfigured />;
  const authPage = AUTH_PAGES.includes(pathname);
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      {authPage ? <AuthHeader /> : <Header />}
      <main id="main" className={authPage ? 'container auth-main' : 'container'}>
        <Routes>
          <Route path="/" element={<FindStock />} />
          <Route path="/list" element={<NeedShop>{(shop) => <ListStock shop={shop} />}</NeedShop>} />
          <Route path="/ask" element={<NeedShop>{(shop) => <AskForStock shop={shop} />}</NeedShop>} />
          <Route path="/deals" element={<NeedShop>{(shop) => <MyDeals shop={shop} />}</NeedShop>} />
          <Route path="/signin" element={<SignIn />} />
          <Route path="/signup" element={<SignUp />} />
          <Route path="/setup" element={<SetupShop />} />
          <Route path="/verify-mobile" element={<VerifyMobile />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="*" element={<Empty title="Page not found."><Link to="/">Go to Find Stock</Link></Empty>} />
        </Routes>
      </main>
      {!authPage && <footer className="container footer">StockLoop · Payment happens offline at pickup. StockLoop never takes money.</footer>}
    </>
  );
}

function AuthHeader() {
  return (
    <header className="site-header auth-header">
      <div className="container header-inner">
        <Link to="/" className="brand" aria-label="StockLoop home">
          <Logo tagline={false} />
        </Link>
      </div>
    </header>
  );
}

const MENU = [
  { to: '/', label: 'Find Stock', icon: '🔍', end: true },
  { to: '/list', label: 'List Extra Stock', icon: '📦' },
  { to: '/ask', label: 'Ask for Stock', icon: '📝' },
  { to: '/deals', label: 'My Deals', icon: '🤝' },
];

function Header() {
  const { session, shop, signOut, loading } = useSession();
  const [open, setOpen] = useState(false);
  const { pathname, search } = useLocation();
  const menuButton = useRef<HTMLButtonElement>(null);

  const closeMenu = useCallback(() => {
    setOpen(false);
    menuButton.current?.focus();
  }, []);

  // Close the side menu when the page changes.
  useEffect(() => setOpen(false), [pathname, search]);

  return (
    <>
      <header className="site-header">
        <div className="container header-inner">
          <Link to="/" className="brand" aria-label="StockLoop home">
            <Logo />
          </Link>
          <nav className="nav nav-wide" aria-label="Main">
            {MENU.map((m) => (
              <NavLink key={m.to} to={m.to} end={m.end}>
                {m.label}
              </NavLink>
            ))}
          </nav>
          <div className="account" aria-live="polite">
            {loading ? null : session ? (
              <>
                <span className="signed-in" data-testid="signed-in-shop" title={shop ? `Signed in as ${shop.name}` : undefined}>
                  <span aria-hidden="true">🏪 </span>
                  {shop ? (
                    <>
                      <span className="signed-in-label">Signed in as </span>
                      <strong>{shop.name}</strong>
                    </>
                  ) : (
                    <Link to="/setup">Create your account</Link>
                  )}
                </span>
                <button type="button" className="btn btn-ghost btn-small wide-only" onClick={() => void signOut()}>
                  Sign out
                </button>
              </>
            ) : (
              <span className="header-actions">
                <Link className="btn btn-ghost btn-small" to="/signin">
                  Sign in
                </Link>
                <Link className="btn btn-primary btn-small wide-only" to="/signup">
                  Create account
                </Link>
              </span>
            )}
            <button
              ref={menuButton}
              type="button"
              className="menu-btn"
              aria-label="Open menu"
              aria-expanded={open}
              aria-controls="side-menu"
              onClick={() => setOpen(true)}
            >
              <span className="burger" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>
      <SideMenu open={open} onClose={closeMenu} />
    </>
  );
}

/** Phone and tablet menu: slides in from the side. */
function SideMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { session, shop, signOut } = useSession();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    document.documentElement.classList.add('menu-open');
    panel.current?.querySelector<HTMLElement>('a, button')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.documentElement.classList.remove('menu-open');
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  return (
    <div className={`drawer${open ? ' open' : ''}`} id="side-menu" inert={!open}>
      <div className="drawer-backdrop" onClick={onClose} />
      <div className="drawer-panel" ref={panel} role="dialog" aria-modal="true" aria-label="Menu">
        <div className="drawer-head">
          <Logo tagline={false} />
          <button type="button" className="drawer-close" aria-label="Close menu" onClick={onClose}>
            ✕
          </button>
        </div>
        {session && shop && (
          <p className="drawer-shop">
            <span aria-hidden="true">🏪</span>
            <span>
              <span className="muted small">Signed in as</span>
              <strong>{shop.name}</strong>
            </span>
          </p>
        )}
        <nav aria-label="Menu" className="drawer-nav">
          {MENU.map((m) => (
            <NavLink key={m.to} to={m.to} end={m.end} onClick={onClose}>
              <span className="drawer-icon" aria-hidden="true">{m.icon}</span>
              {m.label}
            </NavLink>
          ))}
        </nav>
        <div className="drawer-foot">
          {session ? (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                onClose();
                void signOut();
              }}
            >
              Sign out
            </button>
          ) : (
            <>
              <Link className="btn btn-primary" to="/signup" onClick={onClose}>
                Create account
              </Link>
              <Link className="btn btn-ghost" to="/signin" onClick={onClose}>
                Sign in
              </Link>
            </>
          )}
          <p className="muted small">Payment happens offline at pickup.</p>
        </div>
      </div>
    </div>
  );
}

/** Pages that act on behalf of a shop need a signed-in user who belongs to one. */
function NeedShop({ children }: { children: (shop: Shop) => ReactNode }) {
  const { loading, session, shop } = useSession();
  if (loading) return <Loading />;
  if (!session)
    return (
      <Empty title="Sign in to continue.">
        <p>You can browse stock without an account, but listing, asking and ordering need a shop account.</p>
        <p className="actions">
          <Link className="btn btn-primary" to="/signup">Create account</Link>
          <Link className="btn btn-ghost" to="/signin">Sign in</Link>
        </p>
      </Empty>
    );
  if (!shop)
    return (
      <Empty title="Create your StockLoop account first.">
        <Link className="btn btn-primary" to="/setup">Create account</Link>
      </Empty>
    );
  return <>{children(shop)}</>;
}

function NotConfigured() {
  return (
    <main className="container narrow">
      <h1>StockLoop is not connected yet</h1>
      <p>
        Create a file named <code>.env.local</code> in the project folder (copy <code>.env.example</code>) and set{' '}
        <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> from your Supabase project's API settings. Then
        restart <code>npm run dev</code>.
      </p>
      <p>Only use the publishable key. Never put a secret or service_role key in this app.</p>
    </main>
  );
}
