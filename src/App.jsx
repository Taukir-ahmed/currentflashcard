import { useState, useEffect, useRef, useCallback } from "react";

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || "")
  .replace(/\/rest\/v1\/?$/, "")
  .replace(/\/+$/, "");
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const BUCKET = "html-files";

// ============================================================
// DATABASE / STORAGE LAYER
// ============================================================
const DB = {
  _h(extra = {}) {
    return {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      "Content-Type": "application/json",
      ...extra,
    };
  },

  async listFiles() {
    const res = await fetch(
      `${SUPABASE_URL}/storage/v1/object/list/${BUCKET}`,
      {
        method: "POST",
        headers: this._h(),
        body: JSON.stringify({ limit: 100, offset: 0, prefix: "" }),
      }
    );
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || err.error || "Failed to list files");
    }
    return res.json();
  },

  async uploadFile(file) {
    const res = await fetch(
      `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${file.name}`,
      {
        method: "POST",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
          "Content-Type": "text/html",
          "x-upsert": "true",
        },
        body: file,
      }
    );
    if (!res.ok) throw new Error("Upload failed");
    return res.json();
  },

  async fetchFileContent(name) {
    const res = await fetch(
      `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${name}`,
      { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` } }
    );
    if (!res.ok) throw new Error("Failed to fetch file");
    return res.text();
  },

  async deleteFile(name) {
    const res = await fetch(
      `${SUPABASE_URL}/storage/v1/object/${BUCKET}`,
      {
        method: "DELETE",
        headers: this._h(),
        body: JSON.stringify({ prefixes: [name] }),
      }
    );
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || err.error || "Delete failed");
    }
    return res.json();
  },

  async downloadFile(name) {
    const res = await fetch(
      `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${name}`,
      { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` } }
    );
    if (!res.ok) throw new Error("Failed to download file");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },
};

// ============================================================
// HELPERS
// ============================================================
function fmtBytes(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 ** 2) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 ** 2).toFixed(1)} MB`;
}

function fmtDate(d) {
  return new Date(d).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric",
  });
}

// ============================================================
// MAIN APP
// ============================================================
export default function App() {
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);
  const [activeFile, setActiveFile] = useState(null);
  const [htmlContent, setHtmlContent] = useState("");
  const [loadingContent, setLoadingContent] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [toast, setToast] = useState(null);
  const fileInputRef = useRef(null);

  const showToast = (msg, type = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  const loadFiles = useCallback(async () => {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      setError("Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in .env");
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      const data = await DB.listFiles();
      setFiles(data.filter((f) => f.name));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadFiles(); }, [loadFiles]);

  const handleUpload = async (file) => {
    if (!file || !file.name.endsWith(".html")) {
      showToast("Only .html files are supported", "error");
      return;
    }
    setUploading(true);
    try {
      await DB.uploadFile(file);
      await loadFiles();
      showToast(`"${file.name}" uploaded`);
    } catch (e) {
      showToast(e.message, "error");
    } finally {
      setUploading(false);
    }
  };

  const handleFileInput = (e) => {
    const file = e.target.files?.[0];
    if (file) handleUpload(file);
    e.target.value = "";
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleUpload(file);
  };

  const openFile = async (name) => {
    setActiveFile(name);
    setLoadingContent(true);
    setHtmlContent("");
    try {
      const html = await DB.fetchFileContent(name);
      setHtmlContent(html);
    } catch (e) {
      showToast(e.message, "error");
    } finally {
      setLoadingContent(false);
    }
  };

  // Mobile tab: "files" | "preview"
  const [mobileTab, setMobileTab] = useState("files");

  const deleteFile = async (name) => {
    if (!window.confirm(`Delete "${name}"?`)) return;
    try {
      await DB.deleteFile(name);
      if (activeFile === name) {
        setActiveFile(null);
        setHtmlContent("");
        setMobileTab("files");
      }
      await loadFiles();
      showToast(`"${name}" deleted`);
    } catch (e) {
      showToast(e.message, "error");
    }
  };

  const downloadFile = async (name) => {
    try {
      showToast(`Downloading "${name}"...`);
      await DB.downloadFile(name);
      showToast(`"${name}" downloaded`);
    } catch (e) {
      showToast(e.message, "error");
    }
  };

  // When a file is opened on mobile, switch to preview tab
  const openFileMobile = async (name) => {
    await openFile(name);
    setMobileTab("preview");
  };

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Mono:wght@300;400;500&family=Syne:wght@400;600;700;800&display=swap');

        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

        :root {
          --bg: #0b0c0e;
          --surface: #111315;
          --border: #1e2125;
          --border-hover: #2e3338;
          --text: #e8eaed;
          --muted: #5a6070;
          --accent: #d4f060;
          --accent-dim: #b8d44a22;
          --danger: #ff5c5c;
          --radius: 10px;
          --mono: 'DM Mono', monospace;
          --sans: 'Syne', sans-serif;
          --tab-bar-h: 60px;
        }

        html, body { height: 100%; overflow: hidden; }

        body {
          background: var(--bg);
          color: var(--text);
          font-family: var(--sans);
        }

        /* ── DESKTOP LAYOUT ───────────────────────────── */
        .layout {
          display: grid;
          grid-template-columns: 300px 1fr;
          grid-template-rows: 56px 1fr;
          height: 100vh;
          overflow: hidden;
        }

        .header {
          grid-column: 1 / -1;
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 0 20px;
          border-bottom: 1px solid var(--border);
          background: var(--surface);
        }
        .header-logo { font-size: 15px; font-weight: 800; letter-spacing: -0.03em; color: var(--accent); }
        .header-divider { width: 1px; height: 18px; background: var(--border); }
        .header-sub {
          font-size: 12px; font-family: var(--mono);
          color: var(--muted); letter-spacing: 0.08em; text-transform: uppercase;
        }
        .header-spacer { flex: 1; }
        .header-count { font-size: 12px; font-family: var(--mono); color: var(--muted); }

        /* SIDEBAR — desktop only */
        .sidebar {
          border-right: 1px solid var(--border);
          display: flex;
          flex-direction: column;
          overflow: hidden;
          background: var(--surface);
        }
        .sidebar-top {
          padding: 14px;
          border-bottom: 1px solid var(--border);
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .section-label {
          font-size: 10px; font-family: var(--mono);
          letter-spacing: 0.12em; color: var(--muted); text-transform: uppercase;
        }

        /* DROPZONE */
        .dropzone {
          border: 1.5px dashed var(--border-hover);
          border-radius: var(--radius);
          padding: 20px 12px;
          text-align: center;
          cursor: pointer;
          transition: border-color 0.15s, background 0.15s;
          position: relative;
        }
        .dropzone:hover, .dropzone.drag-over { border-color: var(--accent); background: var(--accent-dim); }
        .dropzone input { display: none; }
        .dropzone-icon { font-size: 22px; margin-bottom: 6px; display: block; }
        .dropzone-text { font-size: 12px; color: var(--muted); line-height: 1.6; }
        .dropzone-text strong { color: var(--accent); font-weight: 600; }
        .uploading-bar { margin-top: 8px; height: 2px; border-radius: 2px; background: var(--border); overflow: hidden; }
        .uploading-bar-fill {
          height: 100%; background: var(--accent);
          animation: slide 1s linear infinite;
        }
        @keyframes slide { from { transform: translateX(-100%); } to { transform: translateX(200%); } }

        /* FILE LIST */
        .file-list { flex: 1; overflow-y: auto; padding: 8px; }
        .file-list::-webkit-scrollbar { width: 4px; }
        .file-list::-webkit-scrollbar-track { background: transparent; }
        .file-list::-webkit-scrollbar-thumb { background: var(--border); border-radius: 4px; }

        .file-item {
          display: flex; align-items: center; gap: 10px;
          padding: 9px 10px; border-radius: 7px; cursor: pointer;
          transition: background 0.1s; border: 1px solid transparent; margin-bottom: 2px;
        }
        .file-item:hover { background: #ffffff08; }
        .file-item.active { background: var(--accent-dim); border-color: #d4f06030; }
        .file-icon {
          width: 30px; height: 30px; border-radius: 6px;
          background: #ffffff08; display: flex; align-items: center;
          justify-content: center; font-size: 14px; flex-shrink: 0;
        }
        .file-item.active .file-icon { background: var(--accent-dim); }
        .file-meta { flex: 1; min-width: 0; }
        .file-name {
          font-size: 13px; font-weight: 600;
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--text);
        }
        .file-item.active .file-name { color: var(--accent); }
        .file-info { font-size: 10px; font-family: var(--mono); color: var(--muted); margin-top: 1px; }
        .file-actions {
          display: flex;
          align-items: center;
          gap: 2px;
          flex-shrink: 0;
        }
        .action-btn {
          opacity: 0; background: none; border: none;
          cursor: pointer; padding: 4px; border-radius: 4px;
          display: flex; align-items: center; justify-content: center;
          transition: opacity 0.15s, background 0.1s, color 0.1s;
          color: var(--muted);
        }
        .file-item:hover .action-btn,
        .file-item.active .action-btn { opacity: 1; }
        .download-btn:hover { color: var(--accent); background: #d4f06018; }
        .delete-btn { color: var(--danger); font-size: 13px; }
        .delete-btn:hover { background: #ff5c5c18; }

        .empty-state {
          padding: 32px 16px; text-align: center;
          color: var(--muted); font-size: 12px; font-family: var(--mono); line-height: 1.8;
        }

        /* VIEWER */
        .viewer { display: flex; flex-direction: column; overflow: hidden; background: var(--bg); }
        .viewer-bar {
          display: flex; align-items: center; gap: 10px;
          padding: 10px 16px; border-bottom: 1px solid var(--border);
          background: var(--surface); min-height: 44px;
        }
        .viewer-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--accent); flex-shrink: 0; }
        .viewer-filename { font-size: 13px; font-family: var(--mono); color: var(--text); flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .viewer-badge {
          font-size: 10px; font-family: var(--mono); color: var(--muted);
          background: #ffffff08; padding: 2px 8px; border-radius: 20px;
          letter-spacing: 0.06em; flex-shrink: 0;
        }
        .viewer-actions {
          margin-left: auto;
          display: flex;
          align-items: center;
          gap: 6px;
          flex-shrink: 0;
        }
        .viewer-btn {
          font-family: var(--mono);
          font-size: 11px;
          padding: 3px 9px;
          border-radius: 5px;
          cursor: pointer;
          display: flex;
          align-items: center;
          gap: 5px;
          transition: background 0.15s, border-color 0.15s, color 0.15s;
          flex-shrink: 0;
        }
        .viewer-download-btn {
          background: var(--accent-dim);
          border: 1px solid #d4f06040;
          color: var(--accent);
        }
        .viewer-download-btn:hover {
          background: #d4f06030;
          border-color: var(--accent);
        }
        .viewer-delete-btn {
          background: #ff5c5c14;
          border: 1px solid #ff5c5c35;
          color: var(--danger);
        }
        .viewer-delete-btn:hover {
          background: #ff5c5c28;
          border-color: #ff5c5c60;
        }
        .viewer-frame { flex: 1; position: relative; overflow: hidden; }
        .viewer-frame iframe { width: 100%; height: 100%; border: none; background: #fff; }
        .viewer-placeholder {
          flex: 1; display: flex; flex-direction: column;
          align-items: center; justify-content: center; gap: 12px; color: var(--muted);
        }
        .placeholder-icon { font-size: 40px; opacity: 0.3; }
        .placeholder-text { font-size: 13px; font-family: var(--mono); text-align: center; line-height: 1.8; }

        .loading-ring {
          width: 32px; height: 32px;
          border: 2px solid var(--border); border-top-color: var(--accent);
          border-radius: 50%; animation: spin 0.7s linear infinite;
        }
        @keyframes spin { to { transform: rotate(360deg); } }

        /* TOAST */
        .toast {
          position: fixed; bottom: 24px; right: 24px;
          padding: 10px 16px; border-radius: var(--radius);
          font-size: 13px; font-family: var(--mono); z-index: 999;
          animation: fadeUp 0.2s ease; max-width: 300px;
        }
        .toast.success { background: #d4f06018; border: 1px solid #d4f06040; color: var(--accent); }
        .toast.error   { background: #ff5c5c18; border: 1px solid #ff5c5c40; color: var(--danger); }
        @keyframes fadeUp { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }

        .error-banner {
          padding: 10px 14px; background: #ff5c5c12; border: 1px solid #ff5c5c30;
          border-radius: 7px; font-size: 12px; font-family: var(--mono); color: var(--danger); margin: 8px;
        }

        /* ── MOBILE LAYOUT (≤ 640px) ───────────────────── */
        @media (max-width: 640px) {
          .layout {
            grid-template-columns: 1fr;
            grid-template-rows: 50px 1fr var(--tab-bar-h);
          }

          /* header spans full width, hide subtitle on mobile */
          .header { padding: 0 14px; }
          .header-divider, .header-sub { display: none; }

          /* sidebar becomes a full-screen panel */
          .sidebar {
            border-right: none;
            border-bottom: none;
            /* shown/hidden by data-active */
          }
          .sidebar[data-active="false"] { display: none; }
          .sidebar[data-active="true"]  { display: flex; }

          /* viewer panel */
          .viewer[data-active="false"] { display: none; }
          .viewer[data-active="true"]  { display: flex; }

          /* make action buttons always visible on touch */
          .action-btn, .delete-btn, .download-btn { opacity: 1 !important; }

          /* upload strip on mobile: horizontal */
          .sidebar-top { flex-direction: column; padding: 12px; gap: 10px; }
          .dropzone { padding: 16px 12px; }

          /* toast above tab bar */
          .toast { bottom: calc(var(--tab-bar-h) + 10px); right: 12px; left: 12px; max-width: unset; }

          /* TAB BAR */
          .tab-bar {
            display: flex !important;
            grid-row: 3;
            border-top: 1px solid var(--border);
            background: var(--surface);
          }

          /* upload FAB on mobile inside files panel */
          .mobile-upload-btn {
            display: flex !important;
          }
        }

        /* Tab bar hidden on desktop */
        .tab-bar { display: none; }
        .tab-btn {
          flex: 1; display: flex; flex-direction: column;
          align-items: center; justify-content: center; gap: 4px;
          background: none; border: none; cursor: pointer;
          color: var(--muted); font-family: var(--mono); font-size: 10px;
          letter-spacing: 0.08em; text-transform: uppercase;
          transition: color 0.15s;
          padding: 0;
        }
        .tab-btn.active { color: var(--accent); }
        .tab-btn svg { display: block; }
        .tab-indicator {
          width: 4px; height: 4px; border-radius: 50%;
          background: var(--accent); margin-top: 1px;
          opacity: 0;
        }
        .tab-btn.active .tab-indicator { opacity: 1; }

        /* mobile upload FAB hidden on desktop */
        .mobile-upload-btn { display: none; }
        .mobile-upload-btn button {
          width: 100%; padding: 12px;
          background: var(--accent-dim); border: 1.5px dashed #d4f06050;
          border-radius: var(--radius); color: var(--accent);
          font-family: var(--mono); font-size: 12px; cursor: pointer;
          display: flex; align-items: center; justify-content: center; gap: 8px;
          transition: background 0.15s;
        }
        .mobile-upload-btn button:active { background: #b8d44a30; }
        .mobile-upload-btn input { display: none; }
      `}</style>

      <div className="layout">
        {/* ── HEADER ── */}
        <header className="header">
          <span className="header-logo">htmlvault</span>
          <div className="header-divider" />
          <span className="header-sub">HTML File Viewer</span>
          <div className="header-spacer" />
          <span className="header-count">
            {files.length} file{files.length !== 1 ? "s" : ""}
          </span>
        </header>

        {/* ── SIDEBAR / FILES PANEL ── */}
        <aside className="sidebar" data-active={String(mobileTab === "files")}>
          {/* Desktop dropzone */}
          <div className="sidebar-top">
            <span className="section-label">Upload</span>
            <div
              className={`dropzone${dragging ? " drag-over" : ""}`}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
            >
              <input ref={fileInputRef} type="file" accept=".html" onChange={handleFileInput} />
              <span className="dropzone-icon">⬆</span>
              <div className="dropzone-text">
                <strong>Click or drop</strong> an HTML file<br />.html files only
              </div>
              {uploading && <div className="uploading-bar"><div className="uploading-bar-fill" /></div>}
            </div>
          </div>

          <div style={{ padding: "10px 14px 6px", borderBottom: "1px solid var(--border)" }}>
            <span className="section-label">Files</span>
          </div>

          {error && <div className="error-banner">⚠ {error}</div>}

          <div className="file-list">
            {loading ? (
              <div className="empty-state">loading...</div>
            ) : files.length === 0 ? (
              <div className="empty-state">no files yet<br />upload your first .html</div>
            ) : (
              files.map((f) => (
                <div
                  key={f.id || f.name}
                  className={`file-item${activeFile === f.name ? " active" : ""}`}
                  onClick={() => openFileMobile(f.name)}
                >
                  <div className="file-icon">⬡</div>
                  <div className="file-meta">
                    <div className="file-name">{f.name}</div>
                    <div className="file-info">
                      {f.metadata?.size ? fmtBytes(f.metadata.size) : "—"}
                      {f.created_at ? ` · ${fmtDate(f.created_at)}` : ""}
                    </div>
                  </div>
                  <div className="file-actions">
                    <button
                      className="action-btn download-btn"
                      onClick={(e) => { e.stopPropagation(); downloadFile(f.name); }}
                      title={`Download ${f.name}`}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="7 10 12 15 17 10" />
                        <line x1="12" y1="15" x2="12" y2="3" />
                      </svg>
                    </button>
                    <button
                      className="action-btn delete-btn"
                      onClick={(e) => { e.stopPropagation(); deleteFile(f.name); }}
                      title={`Delete ${f.name}`}
                    >✕</button>
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>

        {/* ── VIEWER PANEL ── */}
        <main className="viewer" data-active={String(mobileTab === "preview")}>
          {activeFile ? (
            <>
              <div className="viewer-bar">
                <div className="viewer-dot" />
                <span className="viewer-filename">{activeFile}</span>
                <span className="viewer-badge">live preview</span>
                <div className="viewer-actions">
                  <button
                    className="viewer-btn viewer-download-btn"
                    onClick={() => downloadFile(activeFile)}
                    title={`Download ${activeFile}`}
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                    Download
                  </button>
                  <button
                    className="viewer-btn viewer-delete-btn"
                    onClick={() => deleteFile(activeFile)}
                    title={`Delete ${activeFile}`}
                  >
                    ✕ Delete
                  </button>
                </div>
              </div>
              <div className="viewer-frame">
                {loadingContent ? (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%" }}>
                    <div className="loading-ring" />
                  </div>
                ) : (
                  <iframe
                    key={activeFile + htmlContent.length}
                    srcDoc={htmlContent}
                    sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                    title={activeFile}
                  />
                )}
              </div>
            </>
          ) : (
            <>
              <div className="viewer-bar">
                <span style={{ fontSize: 12, fontFamily: "var(--mono)", color: "var(--muted)" }}>
                  no file selected
                </span>
              </div>
              <div className="viewer-placeholder">
                <div className="placeholder-icon">⬡</div>
                <div className="placeholder-text">
                  pick a file from the<br />Files tab to preview it
                </div>
              </div>
            </>
          )}
        </main>

        {/* ── BOTTOM TAB BAR (mobile only) ── */}
        <nav className="tab-bar">
          <button
            className={`tab-btn${mobileTab === "files" ? " active" : ""}`}
            onClick={() => setMobileTab("files")}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
              <rect x="3" y="2" width="9" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.5"/>
              <rect x="8" y="6" width="9" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.5" fill="var(--surface)"/>
            </svg>
            Files
            <div className="tab-indicator" />
          </button>

          {/* Upload tab (mobile) */}
          <button
            className="tab-btn"
            onClick={() => fileInputRef.current?.click()}
            style={{ color: uploading ? "var(--accent)" : undefined }}
          >
            <input ref={fileInputRef} type="file" accept=".html" onChange={handleFileInput} style={{ display: "none" }} />
            {uploading ? (
              <div className="loading-ring" style={{ width: 20, height: 20, borderWidth: 1.5 }} />
            ) : (
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.5"/>
                <path d="M10 13V7M7.5 9.5L10 7l2.5 2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            )}
            {uploading ? "uploading" : "upload"}
            <div className="tab-indicator" style={{ opacity: 0 }} />
          </button>

          <button
            className={`tab-btn${mobileTab === "preview" ? " active" : ""}`}
            onClick={() => setMobileTab("preview")}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
              <rect x="2" y="4" width="16" height="12" rx="2" stroke="currentColor" strokeWidth="1.5"/>
              <path d="M6 8h8M6 11h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
            Preview
            <div className="tab-indicator" />
          </button>
        </nav>
      </div>

      {toast && <div className={`toast ${toast.type}`}>{toast.msg}</div>}
    </>
  );
}
