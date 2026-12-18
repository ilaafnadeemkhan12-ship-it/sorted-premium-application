/**
 * Thin wrapper over the browser's Web Speech API. Support varies: Chrome, Edge and Safari
 * have recognition (Chrome sends audio to Google's speech service); Firefox does not.
 * Nothing here records or stores audio itself.
 */

interface RecognitionResultLike { isFinal: boolean; 0: { transcript: string } }
interface RecognitionEventLike { resultIndex: number; results: ArrayLike<RecognitionResultLike> }
interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => RecognitionLike;

function ctor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const speechSupported = () => ctor() !== null;
export const speakSupported = () => typeof window !== "undefined" && "speechSynthesis" in window;

export interface Listener {
  stop(): void;
}

/** One utterance (push to talk). Resolves with the final transcript or "" if nothing was heard. */
export function listenOnce(onInterim?: (text: string) => void): { promise: Promise<string>; stop: () => void } {
  const C = ctor();
  if (!C) return { promise: Promise.reject(new Error("Voice input isn't supported in this browser.")), stop: () => {} };
  const r = new C();
  r.lang = "en-AE";
  r.continuous = false;
  r.interimResults = true;
  let finalText = "";
  const promise = new Promise<string>((resolve, reject) => {
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += res[0].transcript;
        else interim += res[0].transcript;
      }
      onInterim?.((finalText + interim).trim());
    };
    r.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") resolve("");
      else reject(new Error(e.error === "not-allowed" ? "Microphone permission was blocked. Allow it in your browser to talk to Fin." : `Voice input failed (${e.error}).`));
    };
    r.onend = () => resolve(finalText.trim());
  });
  try {
    r.start();
  } catch {
    return { promise: Promise.reject(new Error("Couldn't start the microphone.")), stop: () => {} };
  }
  return { promise, stop: () => r.stop() };
}

/**
 * Keeps listening for the wake phrase while the page is open. Browsers end recognition
 * sessions after silence, so it restarts itself until stopped.
 */
export function listenForWake(onPhrase: (text: string) => void, onError: (message: string) => void): Listener {
  const C = ctor();
  if (!C) {
    onError("Voice input isn't supported in this browser.");
    return { stop: () => {} };
  }
  let stopped = false;
  let r: RecognitionLike | null = null;
  let failures = 0;
  const begin = () => {
    if (stopped) return;
    r = new C();
    r.lang = "en-AE";
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      failures = 0;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) onPhrase(e.results[i][0].transcript.trim());
      }
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        stopped = true;
        onError("Microphone permission was blocked, so Fin stopped listening.");
      } else if (e.error !== "no-speech" && e.error !== "aborted") {
        failures++;
      }
    };
    r.onend = () => {
      if (stopped) return;
      if (failures > 5) {
        stopped = true;
        onError("Fin stopped listening after repeated errors. Try again later.");
        return;
      }
      setTimeout(begin, 250);
    };
    try {
      r.start();
    } catch {
      setTimeout(begin, 1000);
    }
  };
  begin();
  return {
    stop: () => {
      stopped = true;
      r?.abort();
    },
  };
}

export function speak(text: string) {
  if (!speakSupported()) return;
  const clean = text.replace(/[•✦🎯📺☕🛍️🛒🚕🌤️]/gu, "").replace(/AED\s?([\d,.]+)/g, "$1 dirhams").slice(0, 400);
  const u = new SpeechSynthesisUtterance(clean);
  u.lang = "en-GB";
  u.rate = 1.02;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if (speakSupported()) window.speechSynthesis.cancel();
}
