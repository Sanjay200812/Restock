import { t } from '../lib/i18n';
import { useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { getAreas } from '../lib/api';
import { rememberedArea } from '../lib/location';
import { useSession } from '../lib/session';
import { useAsync } from '../lib/useAsync';
import { SparkIcon } from './Icons';
import { StockAssistantDialog } from './StockAssistant';

/**
 * Floating "Ask AI" button, on every page except sign-in pages. It searches the
 * area you are looking at (or your last area, or your shop's area).
 */
export function AiFab() {
  const [open, setOpen] = useState(false);
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { shop } = useSession();
  const areas = useAsync(getAreas, []);

  const fromUrl = pathname === '/' ? params.get('area') : null;
  const areaId = fromUrl || rememberedArea() || shop?.area_id || '';
  const area = areas.data?.find((a) => a.id === areaId);

  return (
    <>
      <button
        type="button"
        className="ai-fab"
        aria-haspopup="dialog"
        aria-label={t('Ask AI')}
        onClick={() => (area ? setOpen(true) : navigate('/'))}
      >
        <SparkIcon size={22} />
        <span className="ai-fab-label">{t('Ask AI')}</span>
      </button>
      {open && area && (
        <StockAssistantDialog
          areaId={area.id}
          areaName={area.name}
          onClose={() => setOpen(false)}
          onOpen={(shopId, q) => {
            setOpen(false);
            navigate(`/?${new URLSearchParams({ area: area.id, shop: shopId, q }).toString()}`);
          }}
        />
      )}
    </>
  );
}
