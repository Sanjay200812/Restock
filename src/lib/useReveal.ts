import { useEffect } from 'react';

/** Adds "scrolled" to the header once the page is scrolled, for its shadow. */
export function useScrolled(): void {
  useEffect(() => {
    const on = () => document.documentElement.classList.toggle('scrolled', window.scrollY > 8);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
}
