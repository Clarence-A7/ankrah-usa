"use client";

import React, { useRef, useState } from "react";
import { Megaphone, Loader2, Pencil, Trash2, Image as ImageIcon, Pin } from "lucide-react";
import {
  listFeedPosts,
  createFeedPost,
  updateFeedPost,
  toggleFeedPost,
  deleteFeedPost,
  type FeedPostView,
  type FeedPostInput,
} from "@/app/actions/feed-posts";
import { FEED_TYPES, type FeedType } from "@/app/actions/feed-constants";

type Banner = { kind: "ok" | "err"; text: string };

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "0.55rem 0.7rem",
  border: "1px solid #cbd5e1",
  borderRadius: 8,
  fontSize: "0.92rem",
  boxSizing: "border-box",
};
const labelText: React.CSSProperties = { fontSize: "0.8rem", fontWeight: 600, color: "#475569" };
const fieldCol: React.CSSProperties = { display: "flex", flexDirection: "column", gap: "0.3rem" };
const th: React.CSSProperties = {
  textAlign: "left",
  padding: "8px 10px",
  fontSize: "0.72rem",
  textTransform: "uppercase",
  letterSpacing: "0.04em",
  color: "#64748b",
  borderBottom: "1px solid #e2e8f0",
};
const td: React.CSSProperties = { padding: "9px 10px", fontSize: "0.88rem", color: "#334155", borderBottom: "1px solid #f1f5f9", verticalAlign: "top" };

const TYPE_META: Record<FeedType, { label: string; bg: string; fg: string }> = {
  news: { label: "News", bg: "#eef2ff", fg: "#4338ca" },
  promo: { label: "Promo", bg: "#fff7ed", fg: "#c2410c" },
  photo: { label: "Photo", bg: "#ecfeff", fg: "#0e7490" },
  tip: { label: "Tip", bg: "#f0fdf4", fg: "#15803d" },
};

const BLANK: FeedPostInput = {
  type: "news",
  title: "",
  body: "",
  image: "",
  linkUrl: "",
  linkLabel: "",
  pinned: false,
  published: true,
};

// Downscale + re-encode a picked image to a base64 JPEG so rows (and the
// customer-facing payload) stay small. Longest edge 1280px, ~0.82 quality.
function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error("That file isn't a readable image."));
      img.onload = () => {
        const MAX = 1280;
        let { width, height } = img;
        if (width > MAX || height > MAX) {
          const scale = MAX / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas not available."));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  } catch {
    return iso.slice(0, 10);
  }
}

export default function NewsManager({ initialPosts }: { initialPosts: FeedPostView[] }) {
  const [posts, setPosts] = useState<FeedPostView[]>(initialPosts);
  const [form, setForm] = useState<FeedPostInput>(BLANK);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [imgBusy, setImgBusy] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function set<K extends keyof FeedPostInput>(k: K, v: FeedPostInput[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }
  function resetForm() {
    setForm(BLANK);
    setEditingId(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function refresh() {
    try {
      setPosts(await listFeedPosts());
    } catch {
      /* leave the list as-is on a refresh error */
    }
  }

  async function onPickImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImgBusy(true);
    setBanner(null);
    try {
      const dataUrl = await compressImage(file);
      if (dataUrl.length > 1_400_000) {
        setBanner({ kind: "err", text: "That image is still too large after compression — try a smaller one." });
      } else {
        set("image", dataUrl);
        if (form.type === "news") set("type", "photo");
      }
    } catch (err) {
      setBanner({ kind: "err", text: err instanceof Error ? err.message : "Could not process that image." });
    } finally {
      setImgBusy(false);
    }
  }

  function onEdit(p: FeedPostView) {
    setEditingId(p.id);
    setForm({
      type: p.type,
      title: p.title,
      body: p.body,
      image: p.image,
      linkUrl: p.linkUrl,
      linkLabel: p.linkLabel,
      pinned: p.pinned,
      published: p.published,
    });
    setBanner(null);
    if (fileRef.current) fileRef.current.value = "";
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function onSubmit() {
    setBusy(true);
    setBanner(null);
    try {
      const res = editingId ? await updateFeedPost(editingId, form) : await createFeedPost(form);
      if (res.success) {
        setBanner({ kind: "ok", text: editingId ? "Post updated." : "Post published." });
        resetForm();
        await refresh();
      } else {
        setBanner({ kind: "err", text: res.error ?? "Could not save the post." });
      }
    } catch {
      setBanner({ kind: "err", text: "Could not save the post." });
    } finally {
      setBusy(false);
    }
  }

  async function onToggle(p: FeedPostView) {
    const res = await toggleFeedPost(p.id, !p.published);
    if (res.success) await refresh();
    else setBanner({ kind: "err", text: res.error ?? "Could not update the post." });
  }

  async function onDelete(p: FeedPostView) {
    if (typeof window !== "undefined" && !window.confirm(`Delete "${p.title}"? This can't be undone.`)) return;
    const res = await deleteFeedPost(p.id);
    if (res.success) {
      if (editingId === p.id) resetForm();
      await refresh();
    } else {
      setBanner({ kind: "err", text: res.error ?? "Could not delete the post." });
    }
  }

  return (
    <div style={{ padding: "2rem", maxWidth: 940 }}>
      <h1 style={{ fontSize: "1.5rem", color: "#2e63af", margin: "0 0 0.25rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <Megaphone size={22} /> Updates Feed
      </h1>
      <p style={{ color: "#64748b", fontSize: "0.9rem", margin: "0 0 1.25rem", maxWidth: 680 }}>
        Posts your registered customers see on the &ldquo;Updates&rdquo; page right after they sign in — company news,
        promotions, photos, and shipping tips. Pin an important post to keep it on top; unpublish to hide it without
        deleting.
      </p>

      {banner && (
        <div
          role="status"
          style={{
            margin: "0 0 1rem",
            padding: "10px 14px",
            borderRadius: 10,
            fontSize: "0.9rem",
            background: banner.kind === "ok" ? "#f0fdf4" : "#fef2f2",
            color: banner.kind === "ok" ? "#15803d" : "#b91c1c",
            border: `1px solid ${banner.kind === "ok" ? "#bbf7d0" : "#fecaca"}`,
          }}
        >
          {banner.text}
        </div>
      )}

      {/* Create / edit form */}
      <div style={{ border: "1px solid #e2e8f0", borderRadius: 12, boxShadow: "var(--shadow-sm)", padding: "1.25rem", display: "flex", flexDirection: "column", gap: "0.9rem", background: "#fff" }}>
        <strong style={{ fontSize: "0.95rem", color: "#0f172a" }}>{editingId ? "Edit post" : "New post"}</strong>

        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          <label style={{ ...fieldCol, flex: "1 1 150px" }}>
            <span style={labelText}>Type</span>
            <select value={form.type} onChange={(e) => set("type", e.target.value as FeedType)} style={inputStyle}>
              {FEED_TYPES.map((t) => (
                <option key={t} value={t}>{TYPE_META[t].label}</option>
              ))}
            </select>
          </label>
          <label style={{ ...fieldCol, flex: "3 1 320px" }}>
            <span style={labelText}>Title</span>
            <input type="text" value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Holiday shipping schedule" maxLength={200} style={inputStyle} />
          </label>
        </div>

        <label style={fieldCol}>
          <span style={labelText}>Body</span>
          <textarea value={form.body} onChange={(e) => set("body", e.target.value)} placeholder="Write the announcement…" rows={4} maxLength={5000} style={{ ...inputStyle, resize: "vertical", minHeight: 90 }} />
        </label>

        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          <label style={{ ...fieldCol, flex: "2 1 260px" }}>
            <span style={labelText}>Link URL (optional)</span>
            <input type="url" value={form.linkUrl} onChange={(e) => set("linkUrl", e.target.value)} placeholder="https://ankrahfl.com/promo" maxLength={500} style={inputStyle} />
          </label>
          <label style={{ ...fieldCol, flex: "1 1 160px" }}>
            <span style={labelText}>Button label (optional)</span>
            <input type="text" value={form.linkLabel} onChange={(e) => set("linkLabel", e.target.value)} placeholder="Learn more" maxLength={60} style={inputStyle} />
          </label>
        </div>

        {/* Image */}
        <div style={fieldCol}>
          <span style={labelText}>Image (optional)</span>
          <div style={{ display: "flex", gap: "0.8rem", alignItems: "center", flexWrap: "wrap" }}>
            {form.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={form.image} alt="" style={{ width: 120, height: 80, objectFit: "cover", borderRadius: 8, border: "1px solid #e2e8f0" }} />
            ) : (
              <div style={{ width: 120, height: 80, borderRadius: 8, border: "1px dashed #cbd5e1", display: "flex", alignItems: "center", justifyContent: "center", color: "#94a3b8" }}>
                <ImageIcon size={22} />
              </div>
            )}
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={imgBusy}
                style={{ padding: "0.5rem 0.9rem", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#334155", fontSize: "0.88rem", fontWeight: 600, cursor: imgBusy ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
              >
                {imgBusy && <Loader2 size={14} className="spin" />}
                {imgBusy ? "Processing…" : form.image ? "Replace image" : "Upload image"}
              </button>
              {form.image && (
                <button type="button" onClick={() => { set("image", ""); if (fileRef.current) fileRef.current.value = ""; }} style={{ padding: "0.5rem 0.8rem", borderRadius: 8, border: "none", background: "transparent", color: "#b91c1c", fontSize: "0.85rem", fontWeight: 600, cursor: "pointer" }}>
                  Remove
                </button>
              )}
            </div>
          </div>
          <input ref={fileRef} type="file" accept="image/*" onChange={onPickImage} style={{ display: "none" }} />
        </div>

        <div style={{ display: "flex", gap: "1.5rem", flexWrap: "wrap" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
            <input type="checkbox" checked={form.pinned} onChange={(e) => set("pinned", e.target.checked)} style={{ width: 17, height: 17 }} />
            <span style={labelText}>Pin to top</span>
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
            <input type="checkbox" checked={form.published} onChange={(e) => set("published", e.target.checked)} style={{ width: 17, height: 17 }} />
            <span style={labelText}>Published (visible to customers)</span>
          </label>
        </div>

        <div style={{ display: "flex", gap: "0.6rem", alignItems: "center" }}>
          <button
            type="button"
            onClick={onSubmit}
            disabled={busy || imgBusy}
            style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", padding: "0.6rem 1.1rem", borderRadius: 8, border: "none", fontSize: "0.92rem", fontWeight: 600, color: "#fff", background: busy || imgBusy ? "#94a3b8" : "#2e63af", cursor: busy || imgBusy ? "not-allowed" : "pointer" }}
          >
            {busy && <Loader2 size={16} className="spin" />}
            {busy ? "Saving…" : editingId ? "Update post" : "Publish post"}
          </button>
          {editingId && (
            <button type="button" onClick={resetForm} disabled={busy} style={{ padding: "0.6rem 1rem", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#475569", fontSize: "0.9rem", fontWeight: 600, cursor: "pointer" }}>
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* Existing posts */}
      <div style={{ marginTop: "1.5rem" }}>
        <strong style={{ fontSize: "0.95rem", color: "#0f172a" }}>Posts</strong>
        {posts.length === 0 ? (
          <p style={{ color: "#94a3b8", fontSize: "0.9rem", marginTop: "0.6rem" }}>No posts yet. Publish one above.</p>
        ) : (
          <div style={{ overflowX: "auto", marginTop: "0.6rem", border: "1px solid #e2e8f0", borderRadius: 12, background: "#fff" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={th} />
                  <th style={th}>Post</th>
                  <th style={th}>Type</th>
                  <th style={th}>Date</th>
                  <th style={th}>Status</th>
                  <th style={th} />
                </tr>
              </thead>
              <tbody>
                {posts.map((p) => (
                  <tr key={p.id}>
                    <td style={{ ...td, width: 64 }}>
                      {p.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.image} alt="" style={{ width: 52, height: 40, objectFit: "cover", borderRadius: 6, border: "1px solid #e2e8f0" }} />
                      ) : (
                        <div style={{ width: 52, height: 40, borderRadius: 6, background: "#f1f5f9" }} />
                      )}
                    </td>
                    <td style={{ ...td, maxWidth: 360 }}>
                      <div style={{ fontWeight: 700, color: "#0f172a", display: "flex", alignItems: "center", gap: "0.35rem" }}>
                        {p.pinned && <Pin size={13} style={{ color: "#c2410c" }} />}
                        {p.title}
                      </div>
                      {p.body && <div style={{ color: "#64748b", fontSize: "0.82rem", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>{p.body}</div>}
                    </td>
                    <td style={td}>
                      <span style={{ borderRadius: 999, padding: "2px 10px", fontSize: "0.72rem", fontWeight: 700, background: TYPE_META[p.type].bg, color: TYPE_META[p.type].fg }}>{TYPE_META[p.type].label}</span>
                    </td>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>{fmtDate(p.createdAt)}</td>
                    <td style={td}>
                      <button
                        type="button"
                        onClick={() => onToggle(p)}
                        style={{ border: "none", cursor: "pointer", borderRadius: 999, padding: "2px 10px", fontSize: "0.75rem", fontWeight: 600, background: p.published ? "#dcfce7" : "#f1f5f9", color: p.published ? "#166534" : "#64748b" }}
                      >
                        {p.published ? "Published" : "Hidden"}
                      </button>
                    </td>
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                      <button type="button" onClick={() => onEdit(p)} title="Edit" style={{ border: "none", background: "transparent", cursor: "pointer", color: "#2e63af", padding: "4px" }}>
                        <Pencil size={16} />
                      </button>
                      <button type="button" onClick={() => onDelete(p)} title="Delete" style={{ border: "none", background: "transparent", cursor: "pointer", color: "#b91c1c", padding: "4px" }}>
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
