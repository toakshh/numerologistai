"use client";

import { useEffect, useState } from "react";
import { Check, Pencil, Trash2, X, Plus } from "lucide-react";
import { profileStore, type Profile } from "@/lib/profileStore";

// Optional profile fields, paired with their display labels.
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

export default function ProfileManager() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  // The store throws a single field-specific Error; keep its field + message.
  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null);
  const [listError, setListError] = useState("");
  const [usingFallback, setUsingFallback] = useState(false);
  const [noticeDismissed, setNoticeDismissed] = useState(false);

  async function refresh() {
    try {
      const [list, active] = await Promise.all([
        profileStore.list(),
        profileStore.getActiveId(),
      ]);
      setProfiles(list);
      setActiveId(active);
    } catch {
      // Storage read failed: the session runs on an in-memory fallback.
      setUsingFallback(true);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  function set<K extends keyof FormState>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function resetForm() {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setFieldError(null);
  }

  function startEdit(p: Profile) {
    setEditingId(p.id);
    setFieldError(null);
    setForm({
      fullName: p.fullName,
      dob: p.dob,
      nickname: p.nickname ?? "",
      gender: p.gender ?? "",
      country: p.country ?? "",
      occupation: p.occupation ?? "",
      relationshipStatus: p.relationshipStatus ?? "",
      focusArea: p.focusArea ?? "",
    });
  }

  function buildProfile(): Profile {
    const opt = (v: string) => (v.trim() === "" ? undefined : v.trim());
    return {
      id: editingId ?? "",
      fullName: form.fullName,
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

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFieldError(null);
    try {
      await profileStore.save(buildProfile());
      resetForm();
      await refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save profile";
      if (message.endsWith("is invalid")) {
        setFieldError({ field: message.split(" ")[0], message });
      } else {
        // Not a validation error — treat as a storage failure.
        setUsingFallback(true);
        setFieldError({ field: "", message });
      }
    }
  }

  async function onSetActive(id: string) {
    try {
      await profileStore.setActiveId(id);
      setActiveId(id);
    } catch {
      setUsingFallback(true);
    }
  }

  async function onRemove(id: string) {
    setListError("");
    try {
      await profileStore.remove(id);
      if (editingId === id) resetForm();
      await refresh();
    } catch (err) {
      setListError(err instanceof Error ? err.message : "Could not remove profile");
    }
  }

  const errorFor = (field: string) =>
    fieldError && fieldError.field === field ? fieldError.message : "";

  return (
    <section className="page section">
      <span className="eyebrow">Profiles</span>
      <h2 className="h-section" style={{ marginTop: 10 }}>
        Who are we reading for?
      </h2>

      {usingFallback && !noticeDismissed && (
        <div
          className="card"
          role="status"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            marginTop: 16,
          }}
        >
          <p style={{ color: "var(--text-dim)", fontSize: "0.86rem", margin: 0 }}>
            Saved storage is unavailable. Profiles are kept for this session only.
          </p>
          <button
            type="button"
            className="icon-btn"
            aria-label="Dismiss notice"
            onClick={() => setNoticeDismissed(true)}
          >
            <X />
          </button>
        </div>
      )}

      {/* Profile list */}
      {profiles.length > 0 && (
        <div className="grid" style={{ marginTop: 18 }}>
          {profiles.map((p) => (
            <div
              key={p.id}
              className="card"
              style={{ display: "flex", alignItems: "center", gap: 12 }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <h3>{p.fullName}</h3>
                <p>{p.dob}</p>
              </div>
              {activeId === p.id ? (
                <span className="badge">Active</span>
              ) : (
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => onSetActive(p.id)}
                >
                  <Check /> Set active
                </button>
              )}
              <button
                type="button"
                className="icon-btn"
                aria-label={`Edit ${p.fullName}`}
                onClick={() => startEdit(p)}
              >
                <Pencil />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Remove ${p.fullName}`}
                onClick={() => onRemove(p.id)}
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </div>
      )}

      {listError && <div className="err">{listError}</div>}

      {/* Create / edit form */}
      <form className="card" onSubmit={onSubmit} style={{ marginTop: 18, display: "grid", gap: 14 }}>
        <h3>{editingId ? "Edit profile" : "New profile"}</h3>

        <div>
          <label style={labelStyle} htmlFor="pm-fullName">
            Full name
          </label>
          <input
            id="pm-fullName"
            style={inputStyle}
            value={form.fullName}
            onChange={(e) => set("fullName", e.target.value)}
            placeholder="As on birth certificate"
          />
          {errorFor("fullName") && <div className="err">{errorFor("fullName")}</div>}
        </div>

        <div>
          <label style={labelStyle} htmlFor="pm-dob">
            Date of birth
          </label>
          <input
            id="pm-dob"
            type="date"
            style={inputStyle}
            value={form.dob}
            onChange={(e) => set("dob", e.target.value)}
          />
          {errorFor("dob") && <div className="err">{errorFor("dob")}</div>}
        </div>

        {OPTIONAL_FIELDS.map(([key, label]) => (
          <div key={key}>
            <label style={labelStyle} htmlFor={`pm-${key}`}>
              {label} <span style={{ color: "var(--text-faint)" }}>(optional)</span>
            </label>
            <input
              id={`pm-${key}`}
              style={inputStyle}
              value={form[key]}
              onChange={(e) => set(key, e.target.value)}
            />
            {errorFor(key) && <div className="err">{errorFor(key)}</div>}
          </div>
        ))}

        {fieldError && fieldError.field === "" && (
          <div className="err">{fieldError.message}</div>
        )}

        <div style={{ display: "flex", gap: 10 }}>
          <button type="submit" className="btn">
            <Plus /> {editingId ? "Save changes" : "Add profile"}
          </button>
          {editingId && (
            <button type="button" className="btn ghost" onClick={resetForm}>
              Cancel
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
