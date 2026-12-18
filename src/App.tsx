import type { ReactNode } from 'react';
import { Link, NavLink, Route, Routes } from 'react-router-dom';
import { isConfigured } from './lib/supabase';
import { useSession } from './lib/session';
import type { Shop } from './lib/types';
import { Empty, Loading } from './components/ui';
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

export default function App() {
  if (!isConfigured) return <NotConfigured />;
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <Header />
      <main id="main" className="container">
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
      <footer className="container footer">StockLoop · Payment happens offline at pickup. StockLoop never takes money.</footer>
    </>
  );
}

function Header() {
  const { session, shop, signOut, loading } = useSession();
  return (
    <header className="site-header">
      <div className="container header-inner">
        <Link to="/" className="brand">
          <span className="brand-name">StockLoop</span>
          <span className="brand-tag">Buy, sell or swap extra stock with nearby shops.</span>
        </Link>
        <div className="account" aria-live="polite">
          {loading ? null : session ? (
            <>
              <span className="signed-in" data-testid="signed-in-shop">
                <span aria-hidden="true">🏪 </span>
                {shop ? (
                  <>
                    Signed in as <strong>{shop.name}</strong>
                  </>
                ) : (
                  <Link to="/setup">Create your account</Link>
                )}
              </span>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => void signOut()}>
                Sign out
              </button>
            </>
          ) : (
            <span className="header-actions">
              <Link className="btn btn-ghost btn-small" to="/signin">
                Sign in
              </Link>
              <Link className="btn btn-primary btn-small" to="/signup">
                Create account
              </Link>
            </span>
          )}
        </div>
      </div>
      <nav className="container nav" aria-label="Main">
        <NavLink to="/" end>Find Stock</NavLink>
        <NavLink to="/list">List Extra Stock</NavLink>
        <NavLink to="/ask">Ask for Stock</NavLink>
        <NavLink to="/deals">My Deals</NavLink>
      </nav>
    </header>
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
