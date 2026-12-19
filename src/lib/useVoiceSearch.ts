import { useCallback, useEffect, useRef, useState } from 'react';
import { builtInTerms } from './searchTerms';
import { readLocal } from './readLocal';

/**
 * Voice search with the browser's own speech recognition (Web Speech API).
 * StockLoop never records, uploads, stores or logs audio: the browser turns the
 * speech into text (Chrome and Edge do this with their online speech service),
 * and only that text is used, exactly like typed text.
 *
 * One tap = one session = at most one send. Events from a cancelled or older
 * session are ignored.
 */

export type VoiceLang = 'en-IN' | 'te-IN' | 'hi-IN';

export type VoiceError = 'unsupported' | 'insecure' | 'offline' | 'blocked' | 'no-mic' | 'no-speech' | 'language' | 'failed';

export type VoiceState =
  | { kind: 'idle' }
  | { kind: 'listening'; heard: string; interim: string }
  | { kind: 'heard'; text: string; auto: boolean }
  | { kind: 'error'; reason: VoiceError };

/** After the last final words, wait this long for more (a natural pause). */
const SETTLE_MS = 1600;
/** Only a quantity so far ("8 packs ..."): wait longer for the item. */
const SETTLE_INCOMPLETE_MS = 3500;
/** Time to tap Edit or Cancel before the heard text is searched. */
export const AUTO_SEND_MS = 2500;
/** Stop listening this long after the last words... */
const MAX_LISTEN_MS = 20000;
/** ...and never more than this long after the tap (steady noise keeps "hearing" words). */
const HARD_LIMIT_MS = 30000;

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

function recognitionClass(): (new () => Recognition) | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Can this browser do voice search at all (before any tap)? */
export function voiceAvailability(): 'ok' | 'unsupported' | 'insecure' {
  if (!recognitionClass()) return 'unsupported';
  if (!window.isSecureContext) return 'insecure';
  return 'ok';
}

/**
 * Final pieces, joined. Android Chrome sometimes repeats earlier words in each
 * new final piece ("8 packs", "8 packs of takeaway boxes"); keep the longest.
 */
export function joinFinals(pieces: string[]): string {
  const out: string[] = [];
  for (const raw of pieces) {
    const p = raw.trim();
    if (!p) continue;
    const prev = out[out.length - 1];
    if (prev && (p === prev || p.toLowerCase().startsWith(prev.toLowerCase()))) out[out.length - 1] = p;
    else if (prev && prev.toLowerCase().startsWith(p.toLowerCase())) continue;
    else out.push(p);
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Sent by itself only if it sounds like a stock request: a quantity, or a product
 * we know. Anything else (often background noise heard as words) waits for a tap.
 */
export function soundsLikeRequest(text: string): boolean {
  const r = readLocal(text);
  if (!r.query) return false;
  const known = builtInTerms(r.query);
  return r.saidQuantity || known.aliases.length > 0 || known.related.length > 0;
}

export function useVoiceSearch(onSend: (text: string) => void) {
  const [state, setStateRaw] = useState<VoiceState>({ kind: 'idle' });
  const current = useRef<VoiceState>(state);
  const setState = (s: VoiceState) => {
    current.current = s;
    setStateRaw(s);
  };
  const session = useRef(0);
  const rec = useRef<Recognition | null>(null);
  const timers = useRef<number[]>([]);
  const sent = useRef(new Set<number>());
  const send = useRef(onSend);
  send.current = onSend;

  const clearTimers = () => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
  };
  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));

  /** Stop everything; late events from this session are ignored from now on. */
  const cancel = useCallback(() => {
    session.current += 1;
    clearTimers();
    const r = rec.current;
    rec.current = null;
    if (r) {
      r.onresult = r.onerror = r.onend = null;
      try {
        r.abort();
      } catch {
        /* already stopped */
      }
    }
    setState({ kind: 'idle' });
  }, []);

  const sendOnce = useCallback((id: number, text: string) => {
    if (id !== session.current || sent.current.has(id) || !text.trim()) return;
    sent.current.add(id);
    clearTimers();
    setState({ kind: 'idle' });
    send.current(text.trim());
  }, []);

  const start = useCallback(
    (lang: VoiceLang) => {
      if (rec.current) return; // already listening: a quick second tap does nothing
      cancel();
      const Cls = recognitionClass();
      if (!Cls) return setState({ kind: 'error', reason: 'unsupported' });
      if (!window.isSecureContext) return setState({ kind: 'error', reason: 'insecure' });
      if (navigator.onLine === false) return setState({ kind: 'error', reason: 'offline' });

      const id = ++session.current;
      const r = new Cls();
      rec.current = r;
      r.lang = lang;
      r.continuous = true; // keeps listening through a short pause
      r.interimResults = true;
      r.maxAlternatives = 1;
      let heard = '';
      let interim = '';
      let doneAsked = false;
      let finished = false;
      const startedAt = Date.now();
      const limit = () => Math.max(0, Math.min(MAX_LISTEN_MS, startedAt + HARD_LIMIT_MS - Date.now()));

      const finish = (auto: boolean) => {
        if (id !== session.current || finished) return;
        finished = true;
        clearTimers();
        rec.current = null;
        r.onresult = r.onerror = r.onend = null;
        try {
          r.stop();
        } catch {
          /* already stopped */
        }
        const text = (heard || (auto ? '' : interim)).trim();
        if (!text) return setState({ kind: 'error', reason: 'no-speech' });
        const send = auto && soundsLikeRequest(text);
        setState({ kind: 'heard', text, auto: send });
        if (send) later(() => sendOnce(id, text), AUTO_SEND_MS);
      };

      /** Ask the browser to stop; if it never says it ended, end it ourselves. */
      const stopNow = () => {
        try {
          r.stop();
        } catch {
          /* already stopped */
        }
        later(() => r.onend?.(), 2500);
      };

      r.onresult = (e) => {
        if (id !== session.current || finished) return;
        const finals: string[] = [];
        let open = '';
        for (let i = 0; i < e.results.length; i++) {
          const res = e.results[i];
          if (res.isFinal) finals.push(res[0].transcript);
          else open += ' ' + res[0].transcript;
        }
        heard = joinFinals(finals);
        interim = open.trim();
        setState({ kind: 'listening', heard, interim });
        clearTimers();
        later(stopNow, limit());
        if (doneAsked) later(() => finish(Boolean(heard) && !interim), 1500);
        else if (heard && !interim) {
          // Only a quantity so far: give time to say the item after a pause.
          const wait = readLocal(heard).query ? SETTLE_MS : SETTLE_INCOMPLETE_MS;
          later(() => finish(true), wait);
        }
      };
      r.onerror = (e) => {
        if (id !== session.current || finished) return;
        const reason: VoiceError =
          e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'blocked'
          : e.error === 'audio-capture' ? 'no-mic'
          : e.error === 'no-speech' ? 'no-speech'
          : e.error === 'network' ? 'offline'
          : e.error === 'language-not-supported' ? 'language'
          : e.error === 'aborted' ? 'no-speech'
          : 'failed';
        // Words already final are kept and offered (not lost) if the mic stops on an error.
        if (heard && (reason === 'no-speech' || reason === 'offline')) return finish(reason === 'no-speech');
        finished = true;
        clearTimers();
        rec.current = null;
        setState({ kind: 'error', reason });
      };
      r.onend = () => {
        if (id !== session.current || finished) return;
        // The browser stopped: search only words that became final. Never send on
        // "end" alone; nothing final means nothing is sent.
        if (heard) finish(!doneAsked || !interim);
        else if (doneAsked && interim) finish(false);
        else {
          finished = true;
          clearTimers();
          rec.current = null;
          setState({ kind: 'error', reason: 'no-speech' });
        }
      };
      (r as Recognition & { _done?: () => void })._done = () => {
        doneAsked = true;
        clearTimers();
        later(() => finish(Boolean(heard) && !interim), 1500); // browser did not end in time
        try {
          r.stop(); // asks the browser to finalize what it heard
        } catch {
          finish(false);
        }
      };

      setState({ kind: 'listening', heard: '', interim: '' });
      later(stopNow, limit());
      try {
        r.start();
      } catch {
        rec.current = null;
        setState({ kind: 'error', reason: 'failed' });
      }
    },
    [cancel, sendOnce],
  );

  /** "Done": stop listening now (for a browser that does not notice the end). */
  const done = useCallback(() => {
    (rec.current as (Recognition & { _done?: () => void }) | null)?._done?.();
  }, []);

  /** "Search now" on heard text (also used when auto-send was not offered). */
  const sendNow = useCallback(() => {
    const s = current.current;
    if (s.kind === 'heard') sendOnce(session.current, s.text);
  }, [sendOnce]);

  /** "Edit": stop the auto-send and hand the text to the text box. */
  const edit = useCallback((): string => {
    const s = current.current;
    const text = s.kind === 'heard' ? s.text : s.kind === 'listening' ? (s.heard + ' ' + s.interim).trim() : '';
    cancel();
    return text;
  }, [cancel]);

  // Leaving the tab cancels listening and any pending send; so does closing the panel.
  useEffect(() => {
    const onHide = () => document.hidden && cancel();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      cancel();
    };
  }, [cancel]);

  return { state, start, cancel, done, edit, sendNow };
}
