import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { createShop, getAreas } from '../lib/api';
import { friendlyError } from '../lib/format';
import { useSession } from '../lib/session';
import { useAsync } from '../lib/useAsync';
import { ErrorNote, Field, Loading } from '../components/ui';

export default function SetupShop() {
  const { session, shop, refreshShop } = useSession();
  const navigate = useNavigate();
  const areas = useAsync(getAreas, []);
  const [name, setName] = useState('');
  const [areaId, setAreaId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!session) return <Navigate to="/signin" replace />;
  if (shop) return <Navigate to="/" replace />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2 || !areaId) {
      setError('Enter your shop name and choose its area.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createShop(name.trim(), areaId);
      await refreshShop();
      navigate('/list');
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="narrow" aria-labelledby="setup-title">
      <h1 id="setup-title">Set up your shop</h1>
      <p className="lead">Your login belongs to one shop. Other shops see this name on your listings and orders.</p>
      {areas.loading ? (
        <Loading />
      ) : (
        <form className="card" onSubmit={submit} noValidate>
          <Field label="Shop name" htmlFor="shop-name">
            <input id="shop-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Area" htmlFor="shop-area">
            <select id="shop-area" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
              <option value="">Choose…</option>
              {areas.data?.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </Field>
          <ErrorNote>{error || areas.error}</ErrorNote>
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Create shop'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
