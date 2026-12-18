"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useStore } from "@/lib/store";
import { HELP_SUGGESTIONS, nudges as computeNudges, respond, type Nudge, type Proposal } from "@/lib/fin/engine";
import { findWake } from "@/lib/fin/parse";
import { aiAvailable, askClaude } from "@/lib/fin/ai";
import { listenForWake, listenOnce, speak, speechSupported, stopSpeaking, type Listener } from "@/lib/fin/voice";
import type { Action } from "@/lib/reducer";
import { Sheet } from "./ui";

type Status = "pending" | "done" | "dismissed";
interface Msg {
  id: number;
  from: "me" | "fin";
  text: string;
  proposals?: Proposal[];
  suggestions?: string[];
  via?: "voice" | "text";
}

interface FinApi {
  open: (prefill?: string) => void;
  ask: (text: string) => void;
  nudges: Nudge[];
  aiEnabled: boolean;
  speech: boolean;
}

const FinContext = createContext<FinApi | null>(null);
export const useFin = () => {
  const c = useContext(FinContext);
  if (!c) throw new Error("useFin outside FinProvider");
  return c;
};

const WAKE_KEY = "sorted.fin.wake";

export function FinProvider({ children }: { children: ReactNode }) {
  const { state, today, dispatch, notify } = useStore();
  const [isOpen, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [aiServer, setAiServer] = useState(false);
  const [listening, setListening] = useState<"off" | "ptt" | "wake">("off");
  const [interim, setInterim] = useState("");
  const [speech, setSpeech] = useState(false);
  const nextId = useRef(1);
  const ptt = useRef<{ stop: () => void } | null>(null);
  const wake = useRef<Listener | null>(null);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const nudges = useMemo(() => computeNudges(state, today), [state, today]);
  const aiEnabled = aiServer && state.consent.ai;

  useEffect(() => {
    let live = true;
    aiAvailable().then((v) => live && setAiServer(v));
    // Feature detection must run after mount (no window during server render).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSpeech(speechSupported());
    return () => {
      live = false;
    };
  }, []);

  const push = useCallback((m: Omit<Msg, "id">) => {
    setMessages((list) => [...list.slice(-60), { ...m, id: nextId.current++ }]);
  }, []);

  const answer = useCallback(
    async (raw: string, via: "voice" | "text") => {
      const text = raw.trim();
      if (!text) return;
      push({ from: "me", text, via });
      const woke = findWake(text);
      const command = woke ?? text;
      if (!command) {
        const r = respond(stateRef.current, today, "help");
        push({ from: "fin", text: "Hi! What can I do for you?", suggestions: r.suggestions });
        if (via === "voice") speak("Hi! What can I do for you?");
        return;
      }
      let reply = null as ReturnType<typeof respond> | null;
      if (aiEnabled) {
        setBusy(true);
        const ai = await askClaude(command, stateRef.current, today);
        setBusy(false);
        if (ai && ai.intents.length) {
          reply = respond(stateRef.current, today, command, ai.intents);
        } else if (ai && ai.reply) {
          reply = { text: ai.reply, proposals: [], suggestions: HELP_SUGGESTIONS.slice(0, 3) };
        }
      }
      reply ??= respond(stateRef.current, today, command);
      push({ from: "fin", text: reply.text, proposals: reply.proposals, suggestions: reply.suggestions, via });
      if (via === "voice") speak(reply.proposals.length ? `${reply.text.split("\n")[0]} Tap confirm to save it.` : reply.text);
    },
    [aiEnabled, push, today],
  );

  const open = useCallback(
    (prefill?: string) => {
      setOpen(true);
      if (prefill) setDraft(prefill);
    },
    [],
  );

  const ask = useCallback(
    (text: string) => {
      setOpen(true);
      void answer(text, "text");
    },
    [answer],
  );

  const confirm = useCallback(
    (p: Proposal) => {
      const actions: Action[] = [...p.actions];
      if (p.nudgeKey) actions.push({ type: "dismissNudge", key: p.nudgeKey });
      const ok = dispatch({ type: "batch", actions }, p.success);
      if (ok) setStatus((s) => ({ ...s, [p.id]: "done" }));
    },
    [dispatch],
  );

  const decline = useCallback(
    (p: Proposal) => {
      setStatus((s) => ({ ...s, [p.id]: "dismissed" }));
    },
    [],
  );

  const dismissNudge = useCallback(
    (n: Nudge) => {
      dispatch({ type: "dismissNudge", key: n.key }, "Okay, I won't mention that again.");
    },
    [dispatch],
  );

  /* ── Voice ── */
  const startPtt = useCallback(() => {
    if (!state.consent.voice) {
      notify("Turn on voice in Settings → Fin to talk to Fin.", "error");
      return;
    }
    stopSpeaking();
    wake.current?.stop();
    wake.current = null;
    setListening("ptt");
    setInterim("");
    const h = listenOnce(setInterim);
    ptt.current = h;
    h.promise
      .then((t) => {
        setInterim("");
        if (t) void answer(t, "voice");
      })
      .catch((e: Error) => notify(e.message, "error"))
      .finally(() => {
        ptt.current = null;
        setListening(sessionStorage.getItem(WAKE_KEY) === "1" ? "wake" : "off");
      });
  }, [answer, notify, state.consent.voice]);

  const stopPtt = () => ptt.current?.stop();

  const startPttRef = useRef(startPtt);
  useEffect(() => {
    startPttRef.current = startPtt;
  }, [startPtt]);


  // Wake-word listener: only with voice consent, only after the user switches it on this session.
  const wantWake = listening === "wake";
  useEffect(() => {
    if (!wantWake || !state.consent.voice || !speech) return;
    const l = listenForWake(
      (phrase) => {
        const rest = findWake(phrase);
        if (rest === null) return;
        setOpen(true);
        if (rest) void answer(phrase, "voice");
        else {
          push({ from: "fin", text: "Yes? I'm listening." });
          speak("Yes?");
          setTimeout(() => startPttRef.current(), 700);
        }
      },
      (message) => {
        notify(message, "error");
        sessionStorage.removeItem(WAKE_KEY);
        setListening("off");
      },
    );
    wake.current = l;
    return () => l.stop();
  }, [wantWake, state.consent.voice, speech, answer, notify, push]);

  // Restore the wake listener choice for this tab only.
  useEffect(() => {
    if (state.consent.voice && sessionStorage.getItem(WAKE_KEY) === "1") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setListening("wake");
    }
    if (!state.consent.voice) {
      sessionStorage.removeItem(WAKE_KEY);
      setListening("off");
    }
  }, [state.consent.voice]);

  const toggleWake = () => {
    if (listening === "wake") {
      sessionStorage.removeItem(WAKE_KEY);
      setListening("off");
      notify("Fin stopped listening for “Hi Fin”.");
    } else {
      if (!state.consent.voice) {
        notify("Turn on voice in Settings → Fin first.", "error");
        return;
      }
      sessionStorage.setItem(WAKE_KEY, "1");
      setListening("wake");
      notify("Listening for “Hi Fin” while this tab is open.");
    }
  };

  const api = useMemo<FinApi>(() => ({ open, ask, nudges, aiEnabled, speech }), [open, ask, nudges, aiEnabled, speech]);

  return (
    <FinContext.Provider value={api}>
      {children}
      <FinPanel
        open={isOpen}
        onClose={() => {
          setOpen(false);
          stopSpeaking();
          ptt.current?.stop();
        }}
        messages={messages}
        status={status}
        nudges={nudges}
        busy={busy}
        draft={draft}
        setDraft={setDraft}
        onSend={(t) => {
          setDraft("");
          void answer(t, "text");
        }}
        onConfirm={confirm}
        onDecline={decline}
        onDismissNudge={dismissNudge}
        listening={listening}
        interim={interim}
        speech={speech}
        voiceAllowed={state.consent.voice}
        onMic={() => (listening === "ptt" ? stopPtt() : startPtt())}
        onToggleWake={toggleWake}
        aiEnabled={aiEnabled}
      />
    </FinContext.Provider>
  );
}

function ProposalCard({ p, status, onConfirm, onDecline }: { p: Proposal; status: Status; onConfirm: () => void; onDecline: () => void }) {
  return (
    <div className={`proposal ${status}`} data-testid="fin-proposal">
      <p className="proposal-title">{p.title}</p>
      {p.lines.filter(Boolean).map((l, i) => (
        <p key={i} className="small proposal-line">{l}</p>
      ))}
      {p.warning && status === "pending" && <p className="small proposal-warn" role="note">⚠ {p.warning}</p>}
      {status === "pending" ? (
        <div className="row" style={{ marginTop: 10 }}>
          <button type="button" className="btn primary small" onClick={onConfirm}>{p.confirmLabel}</button>
          <button type="button" className="btn ghost small" onClick={onDecline}>Not now</button>
        </div>
      ) : (
        <p className="small proposal-done" role="status">{status === "done" ? "✓ Done. Undo is in the message at the bottom." : "Skipped. Nothing changed."}</p>
      )}
    </div>
  );
}

function FinPanel(props: {
  open: boolean; onClose: () => void; messages: Msg[]; status: Record<string, Status>; nudges: Nudge[]; busy: boolean;
  draft: string; setDraft: (v: string) => void; onSend: (t: string) => void;
  onConfirm: (p: Proposal) => void; onDecline: (p: Proposal) => void; onDismissNudge: (n: Nudge) => void;
  listening: "off" | "ptt" | "wake"; interim: string; speech: boolean; voiceAllowed: boolean; onMic: () => void; onToggleWake: () => void; aiEnabled: boolean;
}) {
  const { messages, status, nudges } = props;
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [messages.length, props.busy]);

  const lastSuggestions = [...messages].reverse().find((m) => m.from === "fin")?.suggestions ?? (messages.length === 0 ? HELP_SUGGESTIONS.slice(0, 3) : undefined);

  return (
    <Sheet open={props.open} onClose={props.onClose} title="Fin" description={`Your money assistant. Fin suggests, you confirm. ${props.aiEnabled ? "Using Claude to understand messages." : "Understanding runs on this device."}`}>
      <div className="fin">
        <div className="fin-log" ref={logRef} role="log" aria-live="polite" aria-label="Conversation with Fin">
          {nudges.length > 0 && (
            <section className="fin-nudges" aria-label="Fin noticed">
              <p className="eyebrow" style={{ margin: "0 0 8px" }}>Fin noticed</p>
              {nudges.map((n) => (
                <div key={n.key} className="fin-nudge">
                  <p style={{ margin: 0 }}>{n.text}</p>
                  {n.proposal ? (
                    status[n.proposal.id] === "done" ? null : (
                      <div className="row" style={{ marginTop: 8 }}>
                        <button type="button" className="btn primary small" onClick={() => props.onConfirm(n.proposal!)}>{n.proposal.confirmLabel}</button>
                        <button type="button" className="btn ghost small" onClick={() => props.onDismissNudge(n)}>Dismiss</button>
                      </div>
                    )
                  ) : (
                    <div className="row" style={{ marginTop: 8 }}>
                      <button type="button" className="btn ghost small" onClick={() => props.onDismissNudge(n)}>Got it</button>
                    </div>
                  )}
                </div>
              ))}
            </section>
          )}
          {messages.length === 0 && (
            <div className="bubble fin-b">
              <p>Hi, I&apos;m Fin. Tell me what you spent or received, paste a bank SMS, or ask me to plan a savings goal. I&apos;ll show exactly what changes and wait for your OK.</p>
            </div>
          )}
          {messages.map((m) => (
            <div key={m.id} className={`bubble ${m.from === "me" ? "me-b" : "fin-b"}`}>
              {m.from === "me" && m.via === "voice" && <span className="visually-hidden">You said: </span>}
              {m.text.split("\n").filter(Boolean).map((line, i) => <p key={i}>{line}</p>)}
              {m.proposals?.map((p) => (
                <ProposalCard key={p.id} p={p} status={status[p.id] ?? "pending"} onConfirm={() => props.onConfirm(p)} onDecline={() => props.onDecline(p)} />
              ))}
            </div>
          ))}
          {props.busy && <div className="bubble fin-b" aria-label="Fin is thinking"><p className="typing"><span /><span /><span /></p></div>}
          {props.interim && <div className="bubble me-b interim"><p>{props.interim}…</p></div>}
        </div>

        {lastSuggestions && (
          <div className="chips" aria-label="Suggestions">
            {lastSuggestions.map((s) => (
              <button key={s} type="button" className="chip" onClick={() => props.onSend(s)}>{s}</button>
            ))}
          </div>
        )}

        <form
          className="fin-input"
          onSubmit={(e) => {
            e.preventDefault();
            if (props.draft.trim()) props.onSend(props.draft);
          }}
        >
          <label htmlFor="fin-text" className="visually-hidden">Message Fin</label>
          <textarea
            id="fin-text"
            rows={1}
            value={props.draft}
            placeholder="Message Fin…"
            onChange={(e) => props.setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (props.draft.trim()) props.onSend(props.draft);
              }
            }}
            autoFocus
          />
          {props.speech && (
            <button
              type="button"
              className={`icon-btn mic ${props.listening === "ptt" ? "live" : ""}`}
              onClick={props.onMic}
              aria-pressed={props.listening === "ptt"}
              aria-label={props.listening === "ptt" ? "Stop listening" : "Talk to Fin"}
              title={props.voiceAllowed ? "Talk to Fin" : "Turn on voice in Settings first"}
            >
              🎙
            </button>
          )}
          <button type="submit" className="btn primary" disabled={!props.draft.trim() || props.busy}>Send</button>
        </form>
        <div className="row between small muted" style={{ marginTop: 10 }}>
          {props.speech ? (
            <label className="fin-wake">
              <input type="checkbox" checked={props.listening === "wake"} onChange={props.onToggleWake} disabled={!props.voiceAllowed} />
              <span>Listen for “Hi Fin” in this tab</span>
            </label>
          ) : (
            <span>Voice isn&apos;t available in this browser. Typing “Hi Fin…” works too.</span>
          )}
          <span>Paste bank SMS to log them</span>
        </div>
      </div>
    </Sheet>
  );
}

/** Floating launcher shown next to Quick add. */
export function FinLauncher() {
  const { open, nudges } = useFin();
  return (
    <button type="button" className="btn fin-fab" onClick={() => open()} aria-haspopup="dialog" aria-label={nudges.length ? `Open Fin, ${nudges.length} things to review` : "Open Fin"}>
      <span aria-hidden="true" className="fin-mark">✦</span> Fin
      {nudges.length > 0 && <span className="fin-count" aria-hidden="true">{nudges.length}</span>}
    </button>
  );
}

/** Overview banner. */
export function FinBanner() {
  const { open, nudges, ask } = useFin();
  return (
    <section className="card fin-banner" aria-label="Fin">
      <div>
        <p className="eyebrow" style={{ margin: 0 }}><span aria-hidden="true">✦</span> Fin</p>
        <p style={{ margin: "6px 0 0" }}>
          {nudges.length
            ? `I noticed ${nudges.length} ${nudges.length === 1 ? "thing" : "things"} to check: ${nudges[0].text}`
            : "Say “Hi Fin” or type to log spending, paste a bank SMS, or plan a savings goal."}
        </p>
      </div>
      <div className="row">
        <button type="button" className="btn primary small" onClick={() => open()}>{nudges.length ? "Review" : "Ask Fin"}</button>
        <button type="button" className="btn soft small" onClick={() => ask("Review my spending")}>Review spending</button>
      </div>
    </section>
  );
}
