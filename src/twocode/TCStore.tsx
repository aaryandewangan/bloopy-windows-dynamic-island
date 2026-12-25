import { useCallback, useEffect, useState, type DragEvent, type PointerEvent } from "react";
import { bridge, IS_MOCK, type StoredFile } from "../services/bridge";
import { TCIcon } from "./icons";

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", pdf: "application/pdf", txt: "text/plain", md: "text/markdown", json: "application/json", zip: "application/zip", mp3: "audio/mpeg", mp4: "video/mp4", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
const mimeFor = (file: StoredFile) => MIME[file.kind] ?? "application/octet-stream";
const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
export function TCStore() {
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [hover, setHover] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const flash = (text: string) => { setNotice(text); window.setTimeout(() => setNotice((cur) => (cur === text ? "" : cur)), 2800); };
  const runBusy = async <T,>(work: () => Promise<T>): Promise<T> => {
    setBusy(true);
    const started = performance.now();
    try { return await work(); }
    finally {
      const remain = 420 - (performance.now() - started);
      if (remain > 0) await wait(remain);
      setBusy(false);
    }
  };
  const refresh = useCallback(async () => {
    try { setFiles(await bridge.storeList()); } catch (error) { setNotice(String(error)); }
  }, []);
  const importPaths = useCallback(async (paths: string[]) => {
    if (!paths.length) return;
    try {
      await runBusy(async () => {
        const added = await bridge.storeAddFiles(paths);
        await refresh();
        if (added.length) flash(`Stored ${added.length} file${added.length === 1 ? "" : "s"}`);
      });
    } catch (error) { setNotice(String(error)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    let alive = true; let dispose = () => {};
    void bridge.onNativeFileDrop({ onEnter: () => setHover(true), onLeave: () => setHover(false), onDrop: (paths) => { setHover(false); void importPaths(paths); } })
      .then((un) => { if (alive) dispose = un; else un(); }).catch(() => undefined);
    return () => { alive = false; dispose(); };
  }, [importPaths]);
  const importBrowser = async (list: File[]) => {
    if (!list.length) return;
    try {
      await runBusy(async () => {
        const added = await bridge.storeAddBrowserFiles(list);
        await refresh();
        if (added.length) flash(`Stored ${added.length} file${added.length === 1 ? "" : "s"} (preview)`);
      });
    } catch (error) { setNotice(String(error)); }
  };
  const remove = async (file: StoredFile) => {
    try { await runBusy(async () => { setFiles(await bridge.storeRemove(file.id)); flash(`Removed ${file.name}`); }); }
    catch (error) { setNotice(String(error)); }
  };
  const browserDragStart = (e: DragEvent<HTMLDivElement>, file: StoredFile) => {
    if (!IS_MOCK) return;
    const url = bridge.storeMockUrl(file.id);
    if (!url) { e.preventDefault(); return; }
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData("DownloadURL", `${mimeFor(file)}:${file.name}:${url}`);
    e.dataTransfer.setData("text/uri-list", url);
  };
  const nativeDragStart = (e: PointerEvent<HTMLDivElement>, file: StoredFile) => {
    if (IS_MOCK || e.button !== 0) return;
    void bridge.storeDragOut(file.id).catch((error) => setNotice(String(error)));
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => { e.preventDefault(); setHover(false); if (IS_MOCK) void importBrowser(Array.from(e.dataTransfer.files)); };
  const onDragOver = (e: DragEvent<HTMLDivElement>) => { e.preventDefault(); if (IS_MOCK) e.dataTransfer.dropEffect = "copy"; setHover(true); };
  const onDragLeave = (e: DragEvent<HTMLDivElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHover(false); };
  return (
    <div className="tc-store" data-hover={hover} data-busy={busy} onDragEnter={onDragOver} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <div className="tc-store__copy" aria-hidden="true"><i /></div>
      {files.length === 0 ? (
        <div className="tc-store__empty">
          <span className="tc-store__icon"><TCIcon name="tray" size={38} /></span>
          <b>Drop files here</b>
          <span>Any file type · kept on this PC · drag back out anytime</span>
        </div>
      ) : (
        <>
          <div className="tc-store__grid">
            {files.map((f, i) => (
              <div key={f.id} className="tc-file" style={{ animationDelay: `${i * 45}ms` }} draggable={IS_MOCK} onDragStart={(e) => browserDragStart(e, f)} onPointerDown={(e) => nativeDragStart(e, f)} title="Drag out to copy anywhere">
                <span className="tc-file__ext">{f.kind ? f.kind.slice(0, 4).toUpperCase() : "FILE"}</span>
                <span className="tc-file__meta"><b>{f.name}</b><small>{fmtSize(f.size)} · drag out to copy</small></span>
                <button type="button" className="tc-file__remove" aria-label={`Remove ${f.name}`} title="Remove" disabled={busy} onPointerDown={(e) => e.stopPropagation()} onClick={() => void remove(f)}><TCIcon name="close" size={14} /></button>
              </div>
            ))}
          </div>
          <span className="tc-store__hint">{files.length} file{files.length === 1 ? "" : "s"} on this PC · drag out to copy anywhere</span>
        </>
      )}
      {notice && <div className="tc-store__toast">{notice}</div>}
      {hover && <div className="tc-store__drop"><TCIcon name="tray" size={34} /><b>Drop to store</b></div>}
    </div>
  );
}

