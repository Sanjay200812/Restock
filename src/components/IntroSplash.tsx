import { t } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';

const SEEN = 'stockloop-intro-seen';

/** The intro video that fits this screen: phone, tablet or desktop. */
function introName() {
  const w = window.innerWidth;
  const portrait = window.innerHeight > w;
  if (w < 600) return 'mobile';
  if (w < 1100 && portrait) return 'tablet';
  return w < 900 ? 'tablet' : 'desktop';
}

/** While the intro plays, the page behind it holds its animations (see HeroArt). */
function markIntro(on: boolean) {
  if (on) document.documentElement.dataset.intro = 'on';
  else {
    delete document.documentElement.dataset.intro;
    window.dispatchEvent(new Event('stockloop:intro-done'));
  }
}

function shouldShow() {
  try {
    if (sessionStorage.getItem(SEEN)) return false;
  } catch {
    /* storage blocked: show once per page load */
  }
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  if (navigator.webdriver) return false; // automated checks
  return true;
}

/**
 * The StockLoop logo intro (3 s), once per visit. Tap Skip, press Esc, or wait;
 * it fades into the site. Never blocks the site if the video cannot play.
 */
export function IntroSplash({ onDone }: { onDone?: () => void }) {
  const [show, setShow] = useState(shouldShow);
  // Nothing to play: the site is ready at once.
  const [name] = useState(introName);
  useEffect(() => {
    if (!show) {
      markIntro(false);
      onDone?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);
  const [leaving, setLeaving] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!show) return;
    try {
      sessionStorage.setItem(SEEN, '1');
    } catch {
      /* ignore */
    }
    markIntro(true);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && finish();
    window.addEventListener('keydown', onKey);
    // Safety net: never stay longer than 4.5 s, even if the video stalls.
    const timer = window.setTimeout(finish, 4500);
    video.current?.play().catch(finish);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  function finish() {
    setLeaving(true);
    markIntro(false);
    window.setTimeout(() => {
      setShow(false);
      document.body.style.overflow = '';
    }, 300);
  }

  if (!show) return null;
  return (
    <div className={`intro${leaving ? ' intro-leaving' : ''}`} role="dialog" aria-label={t('StockLoop intro')}>
      <video
        ref={video}
        className="intro-video"
        src={`/intro/${name}.mp4`}
        poster={`/intro/${name}.jpg`}
        autoPlay
        muted
        playsInline
        preload="auto"
        onEnded={finish}
        onError={finish}
        aria-hidden="true"
      />
      <button type="button" className="intro-skip" onClick={finish}>
        {t('Skip')}</button>
    </div>
  );
}
