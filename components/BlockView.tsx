"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Sparkles, Lock } from "lucide-react";
import { API_BASE_URL } from "@/lib/config";
import { DEFAULT_BLOCKS, fetchCatalog } from "@/lib/defaultBlocks";
import { profileStore, type Profile } from "@/lib/profileStore";

// Profile-derived fields the active profile auto-fills, paired with labels.
const OPTIONAL_FIELDS = [
  ["nickname", "Nickname"],
  ["gender", "Gender"],
  ["country", "Country"],
  ["occupation", "Occupation"],
  ["relationshipStatus", "Relationship status"],
  ["focusArea", "Focus area"],
] as const;

type FormState = {
  fullName: string;
  dob: string;
  nickname: string;
  gender: string;
  country: string;
  occupation: string;
  relationshipStatus: string;
  focusArea: string;
};

const EMPTY_FORM: FormState = {
  fullName: "",
  dob: "",
  nickname: "",
  gender: "",
  country: "",
  occupation: "",
  relationshipStatus: "",
  focusArea: "",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  background: "var(--surface)",
  border: "1px solid var(--hairline)",
  borderRadius: 14,
  color: "var(--text)",
  padding: "11px 14px",
  fontFamily: "inherit",
  fontSize: "0.92rem",
};

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: "0.78rem",
  color: "var(--text-dim)",
  marginBottom: 6,
};

// minimal + safe formatter: escape HTML, then apply **bold**
function format(text: string) {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return escaped.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
}

export default function BlockView({ blockId }: { blockId: string }) {
  const block = DEFAULT_BLOCKS.find((b) => b.id === blockId);

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reply, setReply] = useState("");

  // Error handling state for the 403/404/502/429 branches (Requirements 8.3, 11.3-11.5).
  type ErrorKind = "" | "generic" | "gated" | "unknown" | "busy" | "rateLimit";
  const [errorKind, setErrorKind] = useState<ErrorKind>("");
  const [lastBody, setLastBody] = useState<object | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [rateLimitUntil, setRateLimitUntil] = useState<number | null>(null);
  const [noticeDismissed, setNoticeDismissed] = useState(false);

  const rateLimited = rateLimitUntil != null;

  // Re-enable resubmission once the rate-limit window has elapsed (Req 11.5).
  useEffect(() => {
    if (rateLimitUntil == null) return;
    const ms = rateLimitUntil - Date.now();
    if (ms <= 0) {
      setRateLimitUntil(null);
      return;
    }
    const timer = setTimeout(() => setRateLimitUntil(null), ms);
    return () => clearTimeout(timer);
  }, [rateLimitUntil]);

  // Auto-fill from the active profile when one is set; otherwise the fields
  // stay empty and editable for manual entry (Requirements 10.4, 10.5).
  useEffect(() => {
    let active = true;
    (async () => {
      const activeId = await profileStore.getActiveId();
      if (!activeId) return;
      const profile = await profileStore.get(activeId);
      if (!profile || !active) return;
      setForm({
        fullName: profile.fullName,
        dob: profile.dob,
        nickname: profile.nickname ?? "",
        gender: profile.gender ?? "",
        country: profile.country ?? "",
        occupation: profile.occupation ?? "",
        relationshipStatus: profile.relationshipStatus ?? "",
        focusArea: profile.focusArea ?? "",
      });
    })();
    return () => {
      active = false;
    };
  }, []);

  function set<K extends keyof FormState>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function buildProfile(): Profile {
    const opt = (v: string) => (v.trim() === "" ? undefined : v.trim());
    return {
      id: "",
      fullName: form.fullName.trim(),
      dob: form.dob,
      nickname: opt(form.nickname),
      gender: opt(form.gender),
      country: opt(form.country),
      occupation: opt(form.occupation),
      relationshipStatus: opt(form.relationshipStatus),
      focusArea: opt(form.focusArea),
      updatedAt: Date.now(),
    };
  }

  // Read the rate-limit window (seconds) from express-rate-limit standard
  // headers, falling back to 60s when absent/unparseable (Req 11.5).
  function readRateLimitSeconds(res: Response): number {
    const raw = res.headers.get("RateLimit-Reset") || res.headers.get("Retry-After");
    const seconds = raw ? parseInt(raw, 10) : NaN;
    return Number.isFinite(seconds) && seconds > 0 ? seconds : 60;
  }

  // Profile data is transmitted only within this single block call (Req 9.9).
  async function submit(body: object) {
    if (loading) return;
    setError("");
    setErrorKind("");
    setReply("");
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/block`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      let data: any = {};
      try {
        data = await res.json();
      } catch {
        // Some error responses (e.g. 429) may not include a JSON body.
      }
      if (res.ok) {
        setReply(data.reply);
        setRetryCount(0);
        return;
      }
      if (res.status === 403 && data.gated) {
        // Locked / paid block: show a stub paywall affordance (Req 8.3).
        setErrorKind("gated");
      } else if (res.status === 404) {
        // Unknown/disabled block: refresh the catalog and inform the user (Req 11 / design).
        setErrorKind("unknown");
        await fetchCatalog(true);
      } else if (res.status === 502) {
        // Upstream model failure: offer a bounded retry control (Req 11.4).
        setErrorKind("busy");
      } else if (res.status === 429) {
        // Rate limited: dismissible notice + disable until the window elapses (Req 11.5).
        setRateLimitUntil(Date.now() + readRateLimitSeconds(res) * 1000);
        setNoticeDismissed(false);
        setErrorKind("rateLimit");
      } else {
        setError(data.error || "Request failed");
        setErrorKind("generic");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setErrorKind("generic");
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (rateLimited) return;
    const body = {
      blockId,
      profile: buildProfile(),
      question: question.trim() || undefined,
    };
    setLastBody(body);
    setRetryCount(0);
    submit(body);
  }

  // Resubmit the original 502 request, up to 3 attempts (Req 11.4).
  function onRetry() {
    if (!lastBody || retryCount >= 3) return;
    setRetryCount((c) => c + 1);
    submit(lastBody);
  }

  return (
    <main className="app">
      <header className="topbar">
        <Link href="/" className="icon-btn" aria-label="Back">
          <ArrowLeft />
        </Link>
        <span className="wordmark">
          <span className="dot" /> Numerologist <span className="soft">AI</span>
        </span>
      </header>

      <div className="scroll-area">
        <section className="page section">
          <span className="eyebrow">Reading</span>
          <h2 className="h-section" style={{ marginTop: 10 }}>
            {block ? block.title : "Your reading"}
          </h2>
          {block && <p className="lead">{block.description}</p>}

          <form className="card" onSubmit={onSubmit} style={{ marginTop: 18, display: "grid", gap: 14 }}>
            <div>
              <label style={labelStyle} htmlFor="bv-fullName">
                Full name
              </label>
              <input
                id="bv-fullName"
                style={inputStyle}
                value={form.fullName}
                onChange={(e) => set("fullName", e.target.value)}
                placeholder="As on birth certificate"
              />
            </div>

            <div>
              <label style={labelStyle} htmlFor="bv-dob">
                Date of birth
              </label>
              <input
                id="bv-dob"
                type="date"
                style={inputStyle}
                value={form.dob}
                onChange={(e) => set("dob", e.target.value)}
              />
            </div>

            {OPTIONAL_FIELDS.map(([key, label]) => (
              <div key={key}>
                <label style={labelStyle} htmlFor={`bv-${key}`}>
                  {label} <span style={{ color: "var(--text-faint)" }}>(optional)</span>
                </label>
                <input
                  id={`bv-${key}`}
                  style={inputStyle}
                  value={form[key]}
                  onChange={(e) => set(key, e.target.value)}
                />
              </div>
            ))}

            <div>
              <label style={labelStyle} htmlFor="bv-question">
                Your question <span style={{ color: "var(--text-faint)" }}>(optional)</span>
              </label>
              <textarea
                id="bv-question"
                style={{ ...inputStyle, minHeight: 96, resize: "vertical" }}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={`Ask anything about ${block ? block.title.toLowerCase() : "this topic"}…`}
              />
            </div>

            <button type="submit" className="btn" disabled={loading || rateLimited}>
              <Sparkles /> {loading ? "Reading…" : "Get reading"}
            </button>
          </form>

          {errorKind === "generic" && <div className="err">{error}</div>}

          {errorKind === "gated" && (
            <div className="card" style={{ marginTop: 18, textAlign: "center", display: "grid", gap: 8, justifyItems: "center" }}>
              <Lock />
              <h3 className="h-section" style={{ margin: 0 }}>Coming soon</h3>
              <p className="lead" style={{ margin: 0 }}>
                This block is locked. Paid readings are coming soon.
              </p>
            </div>
          )}

          {errorKind === "unknown" && (
            <div className="err">
              This block is no longer available. We refreshed the catalog — please pick another block.
            </div>
          )}

          {errorKind === "busy" && (
            <div className="err" style={{ display: "grid", gap: 10 }}>
              <span>The numerology service is busy.</span>
              <button
                type="button"
                className="btn"
                onClick={onRetry}
                disabled={loading || retryCount >= 3}
              >
                {retryCount >= 3 ? "No more retries" : `Retry${retryCount > 0 ? ` (${retryCount}/3)` : ""}`}
              </button>
            </div>
          )}

          {errorKind === "rateLimit" && !noticeDismissed && (
            <div className="err" style={{ display: "grid", gap: 10 }}>
              <span>Request limit reached. Please wait a moment before trying again.</span>
              <button type="button" className="btn" onClick={() => setNoticeDismissed(true)}>
                Dismiss
              </button>
            </div>
          )}

          {reply && (
            <div
              className="card"
              style={{ marginTop: 18, whiteSpace: "pre-wrap" }}
              dangerouslySetInnerHTML={{ __html: format(reply) }}
            />
          )}
        </section>
      </div>
    </main>
  );
}
