"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Newspaper,
  Loader2,
  Pencil,
  Trash2,
  Image as ImageIcon,
  Bold,
  Italic,
  Heading2,
  Heading3,
  Pilcrow,
  List,
  ListOrdered,
  Link as LinkIcon,
  Link2Off,
} from "lucide-react";
import {
  listBlogPosts,
  createBlogPost,
  updateBlogPost,
  toggleBlogPost,
  deleteBlogPost,
  type BlogPostView,
  type BlogPostInput,
} from "@/app/actions/blog-posts";
import { slugify } from "@/app/actions/blog-constants";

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

const BLANK: BlogPostInput = {
  title: "",
  slug: "",
  subtitle: "",
  excerpt: "",
  cover: "",
  body: "",
  metaDescription: "",
  keywords: "",
  author: "",
  published: true,
};

// Downscale + re-encode a picked image to a base64 JPEG so rows (and the public
// page payload) stay small. Longest edge 1600px for covers / inline art.
function compressImage(file: File, maxEdge = 1600, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error("That file isn't a readable image."));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxEdge || height > maxEdge) {
          const scale = maxEdge / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas not available."));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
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

// Does the editor HTML actually carry content (text or an image)?
function htmlHasContent(html: string): boolean {
  if (!html) return false;
  if (/<img\b/i.test(html)) return true;
  const text = html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
  return text.length > 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// Rich-text editor: a contentEditable surface + a small toolbar. Dependency-free
// (uses the browser's execCommand), outputs plain HTML that the PHP site injects
// into the article body. Uncontrolled: it is remounted (via `editorKey`) when a
// different post is loaded so the caret never jumps mid-typing.
// ─────────────────────────────────────────────────────────────────────────────
const toolBtn: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: 32,
  height: 30,
  border: "1px solid #e2e8f0",
  background: "#fff",
  borderRadius: 6,
  color: "#334155",
  cursor: "pointer",
};

function RichTextEditor({
  editorKey,
  initialHtml,
  onChange,
}: {
  editorKey: string;
  initialHtml: string;
  onChange: (html: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const savedRange = useRef<Range | null>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const [imgBusy, setImgBusy] = useState(false);

  useEffect(() => {
    if (ref.current) ref.current.innerHTML = initialHtml || "";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function sync() {
    onChange(ref.current?.innerHTML ?? "");
  }
  function saveSelection() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && ref.current?.contains(sel.anchorNode)) {
      savedRange.current = sel.getRangeAt(0).cloneRange();
    }
  }
  function restoreSelection() {
    const sel = window.getSelection();
    if (sel && savedRange.current) {
      sel.removeAllRanges();
      sel.addRange(savedRange.current);
    } else {
      ref.current?.focus();
    }
  }
  function exec(cmd: string, value?: string) {
    ref.current?.focus();
    document.execCommand(cmd, false, value);
    sync();
  }
  function block(tag: string) {
    exec("formatBlock", tag);
  }
  function addLink() {
    saveSelection();
    const url = window.prompt("Link URL (https://…)");
    if (!url) return;
    const safe = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    restoreSelection();
    document.execCommand("createLink", false, safe);
    sync();
  }
  async function onPickInlineImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImgBusy(true);
    try {
      const dataUrl = await compressImage(file, 1280, 0.8);
      restoreSelection();
      document.execCommand(
        "insertHTML",
        false,
        `<img src="${dataUrl}" alt="" style="max-width:100%;height:auto;border-radius:8px;margin:1rem 0;" />`,
      );
      sync();
    } catch {
      /* ignore a bad image pick */
    } finally {
      setImgBusy(false);
      if (imgRef.current) imgRef.current.value = "";
    }
  }

  const Btn = ({ title, onDo, children }: { title: string; onDo: () => void; children: React.ReactNode }) => (
    <button
      type="button"
      title={title}
      aria-label={title}
      style={toolBtn}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onDo}
    >
      {children}
    </button>
  );

  return (
    <div style={{ border: "1px solid #cbd5e1", borderRadius: 8, overflow: "hidden" }}>
      <div style={{ display: "flex", gap: 5, flexWrap: "wrap", padding: 6, borderBottom: "1px solid #e2e8f0", background: "#f8fafc" }}>
        <Btn title="Heading" onDo={() => block("<h2>")}><Heading2 size={16} /></Btn>
        <Btn title="Sub-heading" onDo={() => block("<h3>")}><Heading3 size={16} /></Btn>
        <Btn title="Normal text" onDo={() => block("<p>")}><Pilcrow size={16} /></Btn>
        <span style={{ width: 1, background: "#e2e8f0", margin: "0 2px" }} />
        <Btn title="Bold" onDo={() => exec("bold")}><Bold size={16} /></Btn>
        <Btn title="Italic" onDo={() => exec("italic")}><Italic size={16} /></Btn>
        <span style={{ width: 1, background: "#e2e8f0", margin: "0 2px" }} />
        <Btn title="Bulleted list" onDo={() => exec("insertUnorderedList")}><List size={16} /></Btn>
        <Btn title="Numbered list" onDo={() => exec("insertOrderedList")}><ListOrdered size={16} /></Btn>
        <span style={{ width: 1, background: "#e2e8f0", margin: "0 2px" }} />
        <Btn title="Add link" onDo={addLink}><LinkIcon size={16} /></Btn>
        <Btn title="Remove link" onDo={() => exec("unlink")}><Link2Off size={16} /></Btn>
        <button
          type="button"
          title="Insert image"
          aria-label="Insert image"
          style={toolBtn}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { saveSelection(); imgRef.current?.click(); }}
        >
          {imgBusy ? <Loader2 size={16} className="spin" /> : <ImageIcon size={16} />}
        </button>
        <input ref={imgRef} type="file" accept="image/*" onChange={onPickInlineImage} style={{ display: "none" }} />
      </div>
      <div
        key={editorKey}
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        onInput={sync}
        onBlur={() => { saveSelection(); sync(); }}
        onMouseUp={saveSelection}
        onKeyUp={saveSelection}
        className="blog-editor"
        style={{ minHeight: 280, padding: "0.9rem 1rem", fontSize: "0.95rem", lineHeight: 1.6, color: "#1e293b", outline: "none", overflowY: "auto", maxHeight: 520 }}
      />
    </div>
  );
}

export default function BlogManager({ initialPosts }: { initialPosts: BlogPostView[] }) {
  const [posts, setPosts] = useState<BlogPostView[]>(initialPosts);
  const [form, setForm] = useState<BlogPostInput>(BLANK);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);
  const coverRef = useRef<HTMLInputElement>(null);

  function set<K extends keyof BlogPostInput>(k: K, v: BlogPostInput[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }
  function resetForm() {
    setForm(BLANK);
    setEditingId(null);
    if (coverRef.current) coverRef.current.value = "";
  }

  async function refresh() {
    try {
      setPosts(await listBlogPosts());
    } catch {
      /* leave the list as-is on a refresh error */
    }
  }

  async function onPickCover(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCoverBusy(true);
    setBanner(null);
    try {
      const dataUrl = await compressImage(file, 1600, 0.82);
      if (dataUrl.length > 1_400_000) {
        setBanner({ kind: "err", text: "That cover is still too large after compression — try a smaller one." });
      } else {
        set("cover", dataUrl);
      }
    } catch (err) {
      setBanner({ kind: "err", text: err instanceof Error ? err.message : "Could not process that image." });
    } finally {
      setCoverBusy(false);
    }
  }

  function onEdit(p: BlogPostView) {
    setEditingId(p.id);
    setForm({
      title: p.title,
      slug: p.slug,
      subtitle: p.subtitle,
      excerpt: p.excerpt,
      cover: p.cover,
      body: p.body,
      metaDescription: p.metaDescription,
      keywords: p.keywords,
      author: p.author,
      published: p.published,
    });
    setBanner(null);
    if (coverRef.current) coverRef.current.value = "";
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function onSubmit() {
    if (!htmlHasContent(form.body)) {
      setBanner({ kind: "err", text: "Write the post body before saving." });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      const res = editingId ? await updateBlogPost(editingId, form) : await createBlogPost(form);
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

  async function onToggle(p: BlogPostView) {
    const res = await toggleBlogPost(p.id, !p.published);
    if (res.success) await refresh();
    else setBanner({ kind: "err", text: res.error ?? "Could not update the post." });
  }

  async function onDelete(p: BlogPostView) {
    if (typeof window !== "undefined" && !window.confirm(`Delete "${p.title}"? This can't be undone.`)) return;
    const res = await deleteBlogPost(p.id);
    if (res.success) {
      if (editingId === p.id) resetForm();
      await refresh();
    } else {
      setBanner({ kind: "err", text: res.error ?? "Could not delete the post." });
    }
  }

  const slugPreview = form.slug.trim() || slugify(form.title) || "post";

  return (
    <div style={{ padding: "2rem", maxWidth: 940 }}>
      <style>{`
        .blog-editor:empty:before { content: "Write the article… use the toolbar for headings, lists, links and images."; color:#94a3b8; }
        .blog-editor h2 { font-size:1.3rem; font-weight:700; color:#0f172a; margin:1.1rem 0 .5rem; }
        .blog-editor h3 { font-size:1.08rem; font-weight:700; color:#1e293b; margin:1rem 0 .4rem; }
        .blog-editor p { margin:0 0 .75rem; }
        .blog-editor a { color:#2e63af; text-decoration:underline; }
        .blog-editor ul, .blog-editor ol { margin:0 0 .75rem 1.3rem; }
        .blog-editor img { max-width:100%; height:auto; }
        .spin { animation: spin 1s linear infinite; }
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>

      <h1 style={{ fontSize: "1.5rem", color: "#2e63af", margin: "0 0 0.25rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <Newspaper size={22} /> Blog
      </h1>
      <p style={{ color: "#64748b", fontSize: "0.9rem", margin: "0 0 1.25rem", maxWidth: 680 }}>
        Write and manage the articles on the public website&rsquo;s blog. Publish a post and it appears on the site
        automatically — no code or uploads. Unpublish to hide one without deleting it.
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

        <label style={fieldCol}>
          <span style={labelText}>Title</span>
          <input type="text" value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Top 25 Freight Brokers in North America" maxLength={200} style={inputStyle} />
        </label>

        <label style={fieldCol}>
          <span style={labelText}>Sub-heading (optional)</span>
          <input type="text" value={form.subtitle} onChange={(e) => set("subtitle", e.target.value)} placeholder="Who moved the market in 2025 — and what it means for shippers" maxLength={300} style={inputStyle} />
        </label>

        <label style={fieldCol}>
          <span style={labelText}>Card summary (optional — the teaser on the blog index)</span>
          <textarea value={form.excerpt} onChange={(e) => set("excerpt", e.target.value)} placeholder="A short one or two sentence summary shown on the blog listing card." rows={2} maxLength={600} style={{ ...inputStyle, resize: "vertical" }} />
        </label>

        {/* Cover image */}
        <div style={fieldCol}>
          <span style={labelText}>Cover image (shown at the top of the article and on the index card)</span>
          <div style={{ display: "flex", gap: "0.8rem", alignItems: "center", flexWrap: "wrap" }}>
            {form.cover ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={form.cover} alt="" style={{ width: 160, height: 90, objectFit: "cover", borderRadius: 8, border: "1px solid #e2e8f0" }} />
            ) : (
              <div style={{ width: 160, height: 90, borderRadius: 8, border: "1px dashed #cbd5e1", display: "flex", alignItems: "center", justifyContent: "center", color: "#94a3b8" }}>
                <ImageIcon size={24} />
              </div>
            )}
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => coverRef.current?.click()}
                disabled={coverBusy}
                style={{ padding: "0.5rem 0.9rem", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#334155", fontSize: "0.88rem", fontWeight: 600, cursor: coverBusy ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
              >
                {coverBusy && <Loader2 size={14} className="spin" />}
                {coverBusy ? "Processing…" : form.cover ? "Replace cover" : "Upload cover"}
              </button>
              {form.cover && (
                <button type="button" onClick={() => { set("cover", ""); if (coverRef.current) coverRef.current.value = ""; }} style={{ padding: "0.5rem 0.8rem", borderRadius: 8, border: "none", background: "transparent", color: "#b91c1c", fontSize: "0.85rem", fontWeight: 600, cursor: "pointer" }}>
                  Remove
                </button>
              )}
            </div>
          </div>
          <input ref={coverRef} type="file" accept="image/*" onChange={onPickCover} style={{ display: "none" }} />
        </div>

        {/* Body */}
        <div style={fieldCol}>
          <span style={labelText}>Article body</span>
          <RichTextEditor editorKey={editingId ?? "new"} initialHtml={form.body} onChange={(html) => set("body", html)} />
        </div>

        {/* SEO / meta */}
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          <label style={{ ...fieldCol, flex: "2 1 300px" }}>
            <span style={labelText}>Search description (optional — shown in Google results)</span>
            <input type="text" value={form.metaDescription} onChange={(e) => set("metaDescription", e.target.value)} placeholder="A one-line summary for search engines." maxLength={300} style={inputStyle} />
          </label>
          <label style={{ ...fieldCol, flex: "1 1 180px" }}>
            <span style={labelText}>Author (optional)</span>
            <input type="text" value={form.author} onChange={(e) => set("author", e.target.value)} placeholder="Clarence Edmund" maxLength={120} style={inputStyle} />
          </label>
        </div>

        <label style={fieldCol}>
          <span style={labelText}>Keywords / tags (optional — comma-separated, for search engines)</span>
          <input type="text" value={form.keywords} onChange={(e) => set("keywords", e.target.value)} placeholder="usa to ghana shipping, freight forwarding, logistics, Ankrah F&L" maxLength={500} style={inputStyle} />
          <span style={{ fontSize: "0.78rem", color: "#94a3b8" }}>A few comma-separated phrases people might search for. Used in the page&rsquo;s <code>&lt;meta name=&quot;keywords&quot;&gt;</code> tag.</span>
        </label>

        <label style={fieldCol}>
          <span style={labelText}>Web address (optional — auto-made from the title)</span>
          <input type="text" value={form.slug} onChange={(e) => set("slug", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))} placeholder={slugify(form.title) || "top-freight-brokers"} maxLength={220} style={{ ...inputStyle, fontFamily: "ui-monospace, monospace", fontSize: "0.85rem" }} />
          <span style={{ fontSize: "0.78rem", color: "#94a3b8" }}>Lives at <code>post.php?slug={slugPreview}</code></span>
        </label>

        <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer" }}>
          <input type="checkbox" checked={form.published} onChange={(e) => set("published", e.target.checked)} style={{ width: 17, height: 17 }} />
          <span style={labelText}>Published (visible on the website)</span>
        </label>

        <div style={{ display: "flex", gap: "0.6rem", alignItems: "center" }}>
          <button
            type="button"
            onClick={onSubmit}
            disabled={busy || coverBusy}
            style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", padding: "0.6rem 1.1rem", borderRadius: 8, border: "none", fontSize: "0.92rem", fontWeight: 600, color: "#fff", background: busy || coverBusy ? "#94a3b8" : "#2e63af", cursor: busy || coverBusy ? "not-allowed" : "pointer" }}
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
                  <th style={th}>Date</th>
                  <th style={th}>Status</th>
                  <th style={th} />
                </tr>
              </thead>
              <tbody>
                {posts.map((p) => (
                  <tr key={p.id}>
                    <td style={{ ...td, width: 72 }}>
                      {p.cover ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.cover} alt="" style={{ width: 60, height: 42, objectFit: "cover", borderRadius: 6, border: "1px solid #e2e8f0" }} />
                      ) : (
                        <div style={{ width: 60, height: 42, borderRadius: 6, background: "#f1f5f9" }} />
                      )}
                    </td>
                    <td style={{ ...td, maxWidth: 380 }}>
                      <div style={{ fontWeight: 700, color: "#0f172a" }}>{p.title}</div>
                      {p.subtitle && <div style={{ color: "#64748b", fontSize: "0.82rem", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>{p.subtitle}</div>}
                      <div style={{ color: "#94a3b8", fontSize: "0.74rem", marginTop: 3, fontFamily: "ui-monospace, monospace" }}>/{p.slug}</div>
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
