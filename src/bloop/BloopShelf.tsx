import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { bridge, IS_MOCK, type ClipItem, type StoredFile, type TransferInfo, type TransferStatus } from "../services/bridge";
import { BloopIcon } from "./icons";

type ShelfTab = "files" | "clipboard";
const SHELF_TABS: { id: ShelfTab; label: string }[] = [
  { id: "files", label: "Files" },
  { id: "clipboard", label: "Clipboard" },
];
const VIDEO_TARGETS = ["mp4", "mov", "avi", "webm", "mkv", "gif", "mp3"];
const AUDIO_TARGETS = ["mp3", "wav", "ogg", "flac", "aac", "m4a", "opus"];
const RASTER_TARGETS = ["png", "jpg", "webp", "bmp", "gif", "tiff", "svg", "pdf"];
const DOC_TARGETS = ["pdf", "docx", "txt", "md", "html", "epub"];
const CONVERT_TARGETS: Record<string, string[]> = {
  // PDF & documents
  pdf: ["docx", "txt", "md", "jpg", "png", "epub"],
  docx: DOC_TARGETS,
  epub: ["pdf", "docx", "txt", "md", "html"],
  txt: DOC_TARGETS,
  md: DOC_TARGETS,
  markdown: DOC_TARGETS,
  log: DOC_TARGETS,
  html: DOC_TARGETS,
  htm: DOC_TARGETS,
  csv: ["json", "txt"],
  json: ["csv", "txt"],
  // Images
  png: RASTER_TARGETS,
  jpg: RASTER_TARGETS,
  jpeg: RASTER_TARGETS,
  jfif: ["png", "jpg", "webp", "bmp", "gif", "tiff", "pdf"],
  webp: RASTER_TARGETS,
  bmp: RASTER_TARGETS,
  tiff: RASTER_TARGETS,
  tif: RASTER_TARGETS,
  gif: ["mp4", "apng", "png", "jpg", "webp", "bmp", "tiff", "pdf"],
  apng: ["gif", "mp4", "png"],
  heic: ["jpg", "png", "pdf"],
  heif: ["jpg", "png", "pdf"],
  svg: ["png", "jpg", "webp", "pdf"],
  // Video & audio
  mp4: ["mp4", "mov", "avi", "webm", "mkv", "gif", "mp3"],
  m4v: VIDEO_TARGETS,
  mov: VIDEO_TARGETS,
  avi: VIDEO_TARGETS,
  webm: VIDEO_TARGETS,
  mkv: VIDEO_TARGETS,
  flv: VIDEO_TARGETS,
  wmv: VIDEO_TARGETS,
  mpg: VIDEO_TARGETS,
  mpeg: VIDEO_TARGETS,
  ts: VIDEO_TARGETS,
  "3gp": VIDEO_TARGETS,
  mp3: ["mp3", ...AUDIO_TARGETS],
  wav: AUDIO_TARGETS,
  ogg: AUDIO_TARGETS,
  flac: AUDIO_TARGETS,
  aac: AUDIO_TARGETS,
  m4a: AUDIO_TARGETS,
  wma: AUDIO_TARGETS,
  opus: AUDIO_TARGETS,
  aiff: AUDIO_TARGETS,
};
const KIND_ALIASES: Record<string, string> = { jpeg: "jpg", jfif: "jpg", tif: "tiff", markdown: "md", htm: "html", heif: "heic", mpeg: "mpg", aif: "aiff" };
const normalizeKind = (kind: string) => {
  const k = kind.toLowerCase();
  return KIND_ALIASES[k] ?? k;
};
const targetsFor = (kind: string) => {
  const k = normalizeKind(kind);
  return (CONVERT_TARGETS[k] ?? []).filter((target) => target !== k);
};
const CLIP_KIND_LABEL: Record<string, string> = { text: "Text", image: "Image", files: "Files" };
type CompressLevel = "high" | "medium" | "small";
const PACK_LEVELS: { id: CompressLevel; label: string; hint: string }[] = [
  { id: "high", label: "High", hint: "~40% smaller per pass · strongest" },
  { id: "medium", label: "Medium", hint: "~30% smaller per pass · balanced" },
  { id: "small", label: "Small", hint: "~15% smaller per pass · light" },
];

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", pdf: "application/pdf", txt: "text/plain", md: "text/markdown", json: "application/json", zip: "application/zip", mp3: "audio/mpeg", mp4: "video/mp4", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
const mimeFor = (file: StoredFile) => MIME[file.kind] ?? "application/octet-stream";
const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
export function BloopShelf() {
  const [tab, setTab] = useState<ShelfTab>("files");
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [hover, setHover] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState<{ id: string; left: number; top: number; width: number } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [packMenu, setPackMenu] = useState<{ id: string; left: number; top: number; width: number } | null>(null);
  const packRef = useRef<HTMLDivElement | null>(null);
  const [clips, setClips] = useState<ClipItem[]>([]);
  const [clipBusy, setClipBusy] = useState(false);
  const [transfer, setTransfer] = useState<{ file: StoredFile; info: TransferInfo; status: TransferStatus } | null>(null);
  const [transferBusy, setTransferBusy] = useState<string | null>(null);
  const transferTokenRef = useRef<string | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const dragOutRef = useRef(false);

  const flash = useCallback((text: string, ms = 5000) => {
    setNotice(text);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => {
      noticeTimer.current = null;
      setNotice((cur) => (cur === text ? "" : cur));
    }, ms);
  }, []);
  useEffect(() => () => {
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
  }, []);

  const runBusy = useCallback(async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    const started = performance.now();
    try { await work(); }
    finally {
      const remain = 420 - (performance.now() - started);
      if (remain > 0) await wait(remain);
      setBusy(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    try { setFiles(await bridge.storeList()); } catch (error) { flash(String(error)); }
  }, [flash]);

  useEffect(() => { void refresh(); }, [refresh]);

  // Native drops are owned by BloopIsland so they can open Shelf from either
  // minimized stage; it announces stored files and "show files" here.
  useEffect(() => {
    const onFiles = (event: Event) => {
      const detail = (event as CustomEvent<{ added?: StoredFile[] }>).detail;
      setTab("files");
      void refresh().then(() => {
        const count = detail?.added?.length ?? 0;
        if (count) flash(`Shelved ${count} file${count === 1 ? "" : "s"}`);
      });
    };
    const onShowFiles = () => setTab("files");
    window.addEventListener("bloop:shelf-files", onFiles);
    window.addEventListener("bloop:shelf-show-files", onShowFiles);
    return () => {
      window.removeEventListener("bloop:shelf-files", onFiles);
      window.removeEventListener("bloop:shelf-show-files", onShowFiles);
    };
  }, [flash, refresh]);

  const importBrowser = useCallback(async (list: File[]) => {
    if (!IS_MOCK || !list.length) return;
    try {
      await runBusy(async () => {
        const added = await bridge.storeAddBrowserFiles(list);
        await refresh();
        if (added.length) flash(`Shelved ${added.length} file${added.length === 1 ? "" : "s"} (preview)`);
      });
    } catch (error) { flash(String(error)); }
  }, [flash, refresh, runBusy]);

  const stopTransfer = useCallback((token: string | null) => {
    if (token) void bridge.storeTransferStop(token).catch(() => { /* popup already closed */ });
  }, []);

  const closeTransfer = useCallback(() => {
    stopTransfer(transferTokenRef.current);
    transferTokenRef.current = null;
    setTransfer(null);
  }, [stopTransfer]);

  useEffect(() => {
    transferTokenRef.current = transfer?.info.token ?? null;
  }, [transfer]);

  // Collapsing the island or leaving Shelf unmounts this component; stop the
  // server with it so the link does not stay live in the background.
  useEffect(() => () => {
    stopTransfer(transferTokenRef.current);
    transferTokenRef.current = null;
  }, [stopTransfer]);

  const transferToken = transfer?.info.token ?? null;
  const transferDone = transfer?.status.completed ?? false;
  useEffect(() => {
    if (!transferToken || transferDone) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const status = await bridge.storeTransferStatus(transferToken);
        if (cancelled) return;
        setTransfer((cur) => (cur && cur.info.token === transferToken ? { ...cur, status } : cur));
        if (!status.active && !status.completed) {
          cancelled = true;
          setTransfer((cur) => (cur && cur.info.token === transferToken ? null : cur));
        }
      } catch { /* transient poll failure; next tick retries */ }
    };
    void poll();
    const timer = window.setInterval(() => { void poll(); }, 350);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [transferToken, transferDone]);

  const hasTransfer = transfer !== null;
  useEffect(() => {
    if (!hasTransfer) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeTransfer();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [hasTransfer, closeTransfer]);

  const remove = useCallback(async (file: StoredFile) => {
    if (transfer?.file.id === file.id) closeTransfer();
    try {
      await runBusy(async () => {
        setFiles(await bridge.storeRemove(file.id));
        setTargets((cur) => {
          if (!(file.id in cur)) return cur;
          const next = { ...cur };
          delete next[file.id];
          return next;
        });
        setMenu((cur) => (cur?.id === file.id ? null : cur));
        flash(`Removed ${file.name}`);
      });
    } catch (error) { flash(String(error)); }
  }, [closeTransfer, flash, runBusy, transfer?.file.id]);

  const pickTarget = (id: string, value: string) => {
    setTargets((cur) => ({ ...cur, [id]: value }));
    setMenu(null);
  };

  const toggleMenu = (file: StoredFile, trigger: HTMLElement) => {
    setPackMenu(null);
    if (menu?.id === file.id) { setMenu(null); return; }
    const rect = trigger.getBoundingClientRect();
    const width = 148;
    const left = Math.min(Math.max(rect.right - width, 10), window.innerWidth - width - 10);
    setMenu({ id: file.id, left, top: rect.bottom + 6, width });
  };

  const togglePackMenu = (file: StoredFile, trigger: HTMLElement) => {
    setMenu(null);
    if (packMenu?.id === file.id) { setPackMenu(null); return; }
    const rect = trigger.getBoundingClientRect();
    const width = 214;
    const left = Math.min(Math.max(rect.right - width, 10), window.innerWidth - width - 10);
    setPackMenu({ id: file.id, left, top: rect.bottom + 6, width });
  };

  // The dropdown lives in a portal so the scrolling list cannot clip it; keep
  // it above the trigger and inside the window when near the bottom or right.
  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const height = menuRef.current.offsetHeight;
    if (menu.top + height > window.innerHeight - 8) {
      const trigger = document.querySelector<HTMLElement>(`[data-convert-trigger="${CSS.escape(menu.id)}"]`);
      const top = trigger ? Math.max(8, trigger.getBoundingClientRect().top - height - 6) : Math.max(8, window.innerHeight - height - 8);
      if (top !== menu.top) setMenu((cur) => (cur ? { ...cur, top } : cur));
    }
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (event: globalThis.PointerEvent) => {
      if (event.button !== 0) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest(".bloop-cvmenu") || target?.closest(`[data-convert-trigger="${CSS.escape(menu.id)}"]`)) return;
      setMenu(null);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMenu(null); };
    const onScroll = () => setMenu(null);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onScroll);
    document.querySelector(".bloop-shelf__list")?.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onScroll);
      document.querySelector(".bloop-shelf__list")?.removeEventListener("scroll", onScroll, true);
    };
  }, [menu]);

  const convert = useCallback(async (file: StoredFile, to: string) => {
    if (!to || busy) return;
    try {
      await runBusy(async () => {
        const out = await bridge.storeConvert(file.id, to);
        await refresh();
        flash(`Converted ${file.name} → ${out.name}`);
      });
    } catch (error) { flash(String(error)); }
  }, [busy, flash, refresh, runBusy]);

  // Flip the pack popover above its trigger near the bottom edge, same as the
  // convert menu.
  useLayoutEffect(() => {
    if (!packMenu || !packRef.current) return;
    const height = packRef.current.offsetHeight;
    if (packMenu.top + height > window.innerHeight - 8) {
      const trigger = document.querySelector<HTMLElement>(`[data-pack-trigger="${CSS.escape(packMenu.id)}"]`);
      const top = trigger ? Math.max(8, trigger.getBoundingClientRect().top - height - 6) : Math.max(8, window.innerHeight - height - 8);
      if (top !== packMenu.top) setPackMenu((cur) => (cur ? { ...cur, top } : cur));
    }
  }, [packMenu]);

  useEffect(() => {
    if (!packMenu) return;
    const onDown = (event: globalThis.PointerEvent) => {
      if (event.button !== 0) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest(".bloop-packmenu") || target?.closest(`[data-pack-trigger="${CSS.escape(packMenu.id)}"]`)) return;
      setPackMenu(null);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setPackMenu(null); };
    const onScroll = () => setPackMenu(null);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onScroll);
    document.querySelector(".bloop-shelf__list")?.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onScroll);
      document.querySelector(".bloop-shelf__list")?.removeEventListener("scroll", onScroll, true);
    };
  }, [packMenu]);

  const compress = useCallback(async (file: StoredFile, level: CompressLevel) => {
    setPackMenu(null);
    if (busy) return;
    try {
      await runBusy(async () => {
        const out = await bridge.storeCompress(file.id, level);
        await refresh();
        const saved = file.size > 0 ? Math.round((1 - out.size / file.size) * 100) : 0;
        const label = PACK_LEVELS.find((entry) => entry.id === level)?.label ?? level;
        flash(saved > 0
          ? `${label} · ${file.name} → ${out.name} (${fmtSize(file.size)} → ${fmtSize(out.size)}, −${saved}%)`
          : `${label} · ${file.name} → ${out.name} (${fmtSize(out.size)}, no further reduction — exact copy kept)`);
      });
    } catch (error) { flash(String(error)); }
  }, [busy, flash, refresh, runBusy]);

  const startTransfer = useCallback(async (file: StoredFile) => {
    if (transferBusy) return;
    setMenu(null);
    setPackMenu(null);
    setTransferBusy(file.id);
    try {
      const info = await bridge.storeTransferStart(file.id);
      setTransfer({
        file,
        info,
        status: { active: true, completed: false, served: 0, total: info.size, requests: 0, port: info.port },
      });
    } catch (error) { flash(String(error)); }
    finally { setTransferBusy(null); }
  }, [flash, transferBusy]);

  const refreshClips = useCallback(async () => {
    try { setClips(await bridge.clipboardList()); } catch (error) { flash(String(error)); }
  }, [flash]);

  useEffect(() => {
    void refreshClips();
    let off: (() => void) | undefined;
    let cancelled = false;
    void bridge.onClipboard((items) => setClips(items))
      .then((unlisten) => { if (cancelled) unlisten(); else off = unlisten; })
      .catch(() => { /* mock mode or listener unavailable */ });
    return () => { cancelled = true; off?.(); };
  }, [refreshClips]);

  useEffect(() => {
    if (tab === "clipboard") void refreshClips();
  }, [tab, refreshClips]);

  const saveClip = useCallback(async (item: ClipItem) => {
    if (clipBusy) return;
    setClipBusy(true);
    try {
      const saved = await bridge.clipboardSaveToShelf(item.id);
      await refresh();
      flash(`Saved ${saved.name} to Shelf`);
    } catch (error) { flash(String(error)); }
    finally { setClipBusy(false); }
  }, [clipBusy, flash, refresh]);

  const removeClip = useCallback(async (item: ClipItem) => {
    try {
      setClips(await bridge.clipboardRemove(item.id));
    } catch (error) { flash(String(error)); }
  }, [flash]);

  const clearClips = useCallback(async () => {
    if (clipBusy) return;
    setClipBusy(true);
    try {
      setClips(await bridge.clipboardClear());
      flash("Clipboard history cleared");
    } catch (error) { flash(String(error)); }
    finally { setClipBusy(false); }
  }, [clipBusy, flash]);

  const browserClipDragStart = (e: DragEvent<HTMLDivElement>, item: ClipItem) => {
    if (!IS_MOCK) return;
    e.stopPropagation();
    if (item.kind === "text") e.dataTransfer.setData("text/plain", item.text);
    else e.preventDefault();
  };
  const nativeClipDragStart = (e: PointerEvent<HTMLDivElement>, item: ClipItem) => {
    if (IS_MOCK || e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest("button")) return;
    dragOutRef.current = true;
    void bridge.clipboardDragOut(item.id)
      .catch((error) => flash(String(error)))
      .finally(() => { dragOutRef.current = false; });
  };

  const browserDragStart = (e: DragEvent<HTMLDivElement>, file: StoredFile) => {
    if (!IS_MOCK) return;
    const url = bridge.storeMockUrl(file.id);
    if (!url) { e.preventDefault(); return; }
    dragOutRef.current = true;
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData("DownloadURL", `${mimeFor(file)}:${file.name}:${url}`);
    e.dataTransfer.setData("text/uri-list", url);
  };
  const nativeDragStart = (e: PointerEvent<HTMLDivElement>, file: StoredFile) => {
    if (IS_MOCK || e.button !== 0) return;
    dragOutRef.current = true;
    void bridge.storeDragOut(file.id)
      .catch((error) => flash(String(error)))
      .finally(() => { dragOutRef.current = false; });
  };
  const onDragEnd = () => { dragOutRef.current = false; };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setHover(false);
    if (dragOutRef.current) { dragOutRef.current = false; return; }
    if (IS_MOCK) {
      setTab("files");
      void importBrowser(Array.from(e.dataTransfer.files));
    }
  };
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (dragOutRef.current || !IS_MOCK) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setHover(true);
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHover(false); };

  const menuFile = menu ? files.find((f) => f.id === menu.id) ?? null : null;
  const menuOptions = menuFile ? targetsFor(menuFile.kind) : [];
  const menuChosen = menuFile ? targets[menuFile.id] && menuOptions.includes(targets[menuFile.id]) ? targets[menuFile.id] : menuOptions[0] ?? "" : "";

  return (
    <div className="bloop-store bloop-shelf" data-hover={hover} data-busy={busy} onDragEnter={onDragOver} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <div className="bloop-store__copy" aria-hidden="true"><i /></div>
      <div className="bloop-shelf__bar">
        <div className="bloop-shelf__tabs" role="tablist" aria-label="Shelf sections">
          {SHELF_TABS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} data-on={tab === item.id} onClick={() => setTab(item.id)}>{item.label}</button>
          ))}
        </div>
        <div className="bloop-shelf__barmeta">
          {tab === "clipboard" && clips.length > 0 && (
            <button type="button" className="bloop-shelf__clear" disabled={clipBusy} onClick={() => void clearClips()}>Clear all</button>
          )}
          <span className="bloop-shelf__count">
            {tab === "clipboard" ? `${clips.length} copied` : `${files.length} file${files.length === 1 ? "" : "s"}`}
          </span>
        </div>
      </div>

      {tab === "files" && (files.length === 0 ? (
        <div className="bloop-store__empty">
          <span className="bloop-store__icon"><BloopIcon name="tray" size={38} /></span>
          <b>Drop files here</b>
          <span>Any file type — kept on this PC — drag back out anytime</span>
        </div>
      ) : (
        <div className="bloop-shelf__files">
          <div className="bloop-shelf__list" role="list" aria-label="Shelf files">
            {files.map((f, i) => {
              const options = targetsFor(f.kind);
              const chosen = targets[f.id] && options.includes(targets[f.id]) ? targets[f.id] : options[0] ?? "";
              const open = menu?.id === f.id;
              return (
                <div key={f.id} className="bloop-shelf__item" data-file-id={f.id} role="listitem" style={{ animationDelay: `${i * 45}ms` }}>
                  <div
                    className="bloop-shelf__row"
                    draggable={IS_MOCK}
                    onDragStart={(e) => browserDragStart(e, f)}
                    onDragEnd={onDragEnd}
                    onPointerDown={(e) => nativeDragStart(e, f)}
                    title="Drag out to copy anywhere"
                  >
                    <span className="bloop-file__ext">{f.kind ? f.kind.slice(0, 4).toUpperCase() : "FILE"}</span>
                    <span className="bloop-file__meta"><b>{f.name}</b><small>{fmtSize(f.size)}</small></span>
                    {options.length > 0 && (
                      <span className="bloop-shelf__convert">
                        <button
                          type="button"
                          className="bloop-shelf__pick"
                          data-on={open}
                          data-convert-trigger={f.id}
                          aria-haspopup="listbox"
                          aria-expanded={open}
                          aria-label={`Convert ${f.name} to`}
                          disabled={busy}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => { e.stopPropagation(); toggleMenu(f, e.currentTarget); }}
                        >
                          <span>{chosen.toUpperCase()}</span>
                          <svg className="bloop-shelf__chevron" width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        </button>
                        <button
                          type="button"
                          className="bloop-shelf__go"
                          disabled={busy || !chosen}
                          aria-label={`Convert ${f.name} to ${chosen.toUpperCase()}`}
                          title={`Convert to ${chosen.toUpperCase()}`}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => { e.stopPropagation(); void convert(f, chosen); }}
                        >
                          Convert
                        </button>
                      </span>
                    )}
                    <button
                      type="button"
                      className="bloop-shelf__pack"
                      data-on={packMenu?.id === f.id}
                      data-pack-trigger={f.id}
                      aria-haspopup="listbox"
                      aria-expanded={packMenu?.id === f.id}
                      aria-label={`Compress ${f.name}`}
                      title="Compress file size"
                      disabled={busy}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => { e.stopPropagation(); togglePackMenu(f, e.currentTarget); }}
                    >
                      <BloopIcon name="compress" size={12} />
                      <span>Compress</span>
                    </button>
                    <button
                      type="button"
                      className="bloop-shelf__pack bloop-shelf__transfer"
                      aria-label={`Transfer ${f.name} to phone`}
                      title="Transfer to phone via QR"
                      disabled={busy || transferBusy !== null}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => { e.stopPropagation(); void startTransfer(f); }}
                    >
                      {transferBusy === f.id ? <span className="bloop-shelf__spinner" aria-hidden="true" /> : <BloopIcon name="send" size={12} />}
                      <span>Transfer</span>
                    </button>
                    <button
                      type="button"
                      className="bloop-file__remove"
                      aria-label={`Remove ${f.name}`}
                      title="Remove"
                      disabled={busy}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => { e.stopPropagation(); void remove(f); }}
                    >
                      <BloopIcon name="close" size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <span className="bloop-store__hint">{files.length} file{files.length === 1 ? "" : "s"} on this PC — drag out to copy anywhere</span>
        </div>
      ))}

      {tab === "clipboard" && (clips.length === 0 ? (
        <div className="bloop-store__empty">
          <span className="bloop-store__icon"><BloopIcon name="clipboard" size={38} /></span>
          <b>Nothing copied yet</b>
          <span>Copy anything — text, images, files. Drag any card out anywhere on your PC.</span>
        </div>
      ) : (
        <div className="bloop-shelf__clips">
          <div className="bloop-shelf__cliplist" role="list" aria-label="Clipboard history">
            {clips.map((item, i) => (
              <div
                key={item.id}
                className="bloop-shelf__clipcard"
                data-kind={item.kind}
                data-clip-id={item.id}
                role="listitem"
                draggable={IS_MOCK}
                onDragStart={(e) => browserClipDragStart(e, item)}
                onDragEnd={onDragEnd}
                onPointerDown={(e) => nativeClipDragStart(e, item)}
                title="Drag out to paste anywhere"
                style={{ animationDelay: `${Math.min(i, 8) * 35}ms` }}
              >
                {item.kind === "image" && item.preview ? (
                  <span className="bloop-shelf__clipthumb"><img src={item.preview} alt="" draggable={false} /></span>
                ) : (
                  <span className="bloop-shelf__clipbadge" data-kind={item.kind}>
                    <BloopIcon name={item.kind === "text" ? "clipboard" : "tray"} size={16} />
                  </span>
                )}
                <span className="bloop-shelf__clipbody">
                  {item.kind === "text" ? (
                    <b className="bloop-shelf__cliptext">{item.text}</b>
                  ) : item.kind === "image" ? (
                    <b className="bloop-shelf__cliptitle">Image</b>
                  ) : (
                    <>
                      <b className="bloop-shelf__cliptitle">{item.count} file{item.count === 1 ? "" : "s"}</b>
                      <span className="bloop-shelf__clipnames">{item.names.join(", ")}</span>
                    </>
                  )}
                  <small className="bloop-shelf__clipmeta">{CLIP_KIND_LABEL[item.kind] ?? "Clip"} · {fmtSize(item.size)}</small>
                </span>
                <span className="bloop-shelf__clipactions">
                  <button type="button" className="bloop-shelf__clipbtn" title="Save to Files" aria-label="Save to Shelf" disabled={clipBusy} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); void saveClip(item); }}>
                    <BloopIcon name="tray" size={13} /> Save
                  </button>
                  <button type="button" className="bloop-shelf__clipdel" aria-label="Remove from clipboard history" title="Remove" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); void removeClip(item); }}>
                    <BloopIcon name="close" size={13} />
                  </button>
                </span>
              </div>
            ))}
          </div>
          <span className="bloop-store__hint">{clips.length} copied · drag any card out to your desktop or into any app</span>
        </div>
      ))}

      {notice && <div className="bloop-store__toast">{notice}</div>}
      {hover && tab === "files" && <div className="bloop-store__drop"><BloopIcon name="tray" size={34} /><b>Drop to shelf</b></div>}
      {menu && menuFile && menuOptions.length > 0 && createPortal(
        <div
          ref={menuRef}
          className="bloop-cvmenu"
          role="listbox"
          aria-label={`Convert ${menuFile.name} to`}
          style={{ left: menu.left, top: menu.top, width: menu.width }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {menuOptions.map((option) => {
            const on = option === menuChosen;
            return (
              <button
                key={option}
                type="button"
                role="option"
                aria-selected={on}
                className="bloop-cvmenu__opt"
                data-on={on}
                onClick={(e) => { e.stopPropagation(); pickTarget(menuFile.id, option); }}
              >
                <span className="bloop-cvmenu__check" aria-hidden="true">
                  {on && <svg width="11" height="11" viewBox="0 0 12 12" fill="none"><path d="M2.2 6.4 4.8 9l5-6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                </span>
                <span className="bloop-cvmenu__ext">{option.toUpperCase()}</span>
              </button>
            );
          })}
        </div>,
        document.body,
      )}
      {packMenu && (() => {
        const packFile = files.find((f) => f.id === packMenu.id) ?? null;
        if (!packFile) return null;
        return createPortal(
          <div
            ref={packRef}
            className="bloop-cvmenu bloop-packmenu"
            role="listbox"
            aria-label={`Compress ${packFile.name} size`}
            style={{ left: packMenu.left, top: packMenu.top, width: packMenu.width }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <span className="bloop-packmenu__head">Compress size</span>
            {PACK_LEVELS.map((option) => (
              <button
                key={option.id}
                type="button"
                role="option"
                aria-selected={false}
                className="bloop-packmenu__opt"
                onClick={(e) => { e.stopPropagation(); void compress(packFile, option.id); }}
              >
                <span className="bloop-packmenu__body">
                  <b>{option.label}</b>
                  <small>{option.hint}</small>
                </span>
              </button>
            ))}
          </div>,
          document.body,
        );
      })()}
      {transfer && createPortal(
        <div
          className="bloop-transfer"
          role="dialog"
          aria-modal="true"
          aria-label={`Transfer ${transfer.info.file_name} to phone`}
          onPointerDown={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) closeTransfer(); }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="bloop-transfer__card">
            <button type="button" className="bloop-transfer__close" aria-label="Close transfer" title="Close" onClick={closeTransfer}>
              <BloopIcon name="close" size={14} />
            </button>
            <div className="bloop-transfer__qr" data-done={transfer.status.completed}>
              <img src={transfer.info.qr} alt={`QR code for ${transfer.info.url}`} draggable={false} />
              {transfer.status.completed && (
                <span className="bloop-transfer__badge" aria-hidden="true"><BloopIcon name="check" size={20} /></span>
              )}
            </div>
            <div className="bloop-transfer__body">
              <span className="bloop-transfer__eyebrow">Transfer to phone</span>
              <b className="bloop-transfer__name" title={transfer.info.file_name}>{transfer.info.file_name}</b>
              <span className="bloop-transfer__meta">{fmtSize(transfer.info.size)} · {transfer.info.host}:{transfer.info.port}</span>
              {transfer.status.completed ? (
                <span className="bloop-transfer__state" data-tone="done" role="status">
                  <BloopIcon name="check" size={13} />
                  Sent to phone
                </span>
              ) : transfer.status.requests > 0 || transfer.status.served > 0 ? (
                <span className="bloop-transfer__state" data-tone="sending" role="status">
                  <span className="bloop-transfer__spinner" aria-hidden="true" />
                  Sending to phone{transfer.status.total > 0 ? ` · ${Math.min(100, Math.round((transfer.status.served / transfer.status.total) * 100))}%` : ""}
                </span>
              ) : (
                <span className="bloop-transfer__state" data-tone="waiting" role="status">
                  <span className="bloop-transfer__pulse" aria-hidden="true" />
                  Waiting for phone to scan
                </span>
              )}
              <span className="bloop-transfer__steps">Scan the QR code with your phone camera, then tap the link to save the file. Phone and PC on the same Wi-Fi.</span>
              <code className="bloop-transfer__url" title="Transfer link">{transfer.info.url}</code>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
