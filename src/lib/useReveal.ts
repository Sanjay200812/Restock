import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * Elements with class "reveal" fade and slide in as they scroll into view.
 * New ones (after data loads or the page changes) are picked up automatically.
 * With "reduce motion" on, everything is simply shown.
 */
export function useReveal() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !('IntersectionObserver' in window)) {
      document.documentElement.classList.add('no-reveal');
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('in');
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.05 },
    );
    const scan = () => document.querySelectorAll('.reveal:not(.in)').forEach((el) => io.observe(el));
    scan();
    const mo = new MutationObserver(scan);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      io.disconnect();
      mo.disconnect();
    };
  }, [pathname, search]);
}

/** Adds "scrolled" to the header once the page is scrolled, for its shadow. */
export function useScrolled(): void {
  useEffect(() => {
    const on = () => document.documentElement.classList.toggle('scrolled', window.scrollY > 8);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
}
