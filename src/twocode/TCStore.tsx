import { useCallback, useEffect, useState, type DragEvent, type PointerEvent } from "react";
import { bridge, IS_MOCK, type StoredFile } from "../services/bridge";
import { Orb } from "./Orb";
import { TCIcon } from "./icons";

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", pdf: "application/pdf", txt: "text/plain", md: "text/markdown", json: "application/json", zip: "application/zip", mp3: "audio/mpeg", mp4: "video/mp4", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
const mimeFor = (file: StoredFile) => MIME[file.kind] ?? "application/octet-stream";
const when = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
export function TCStore() {
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [hover, setHover] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const flash = (text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice((cur) => (cur === text ? "" : cur)), 3200);
  };
  const refresh = useCallback(async () => {
    try {
      setFiles(await bridge.storeList());
    } catch (error) {
      setNotice(String(error));
    }
  }, []);
  const importPaths = useCallback(async (paths: string[]) => {
    if (!paths.length) return;
    setBusy(true);
    try {
      const added = await bridge.storeAddFiles(paths);
      await refresh();
      if (added.length) flash(`Stored ${added.length} file${added.length === 1 ? "" : "s"} on this PC`);
    } catch (error) {
      setNotice(String(error));
    } finally {
      setBusy(false);
    }
  }, [refresh]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    let alive = true;
    let dispose = () => {};
    void bridge
      .onNativeFileDrop({
        onEnter: () => setHover(true),
        onLeave: () => setHover(false),
        onDrop: (paths) => {
          setHover(false);
          void importPaths(paths);
        },
      })
      .then((un) => {
        if (alive) dispose = un;
        else un();
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      dispose();
    };
  }, [importPaths]);
  const importBrowserFiles = async (list: File[]) => {
    if (!list.length) return;
    setBusy(true);
    try {
      const added = await bridge.storeAddBrowserFiles(list);
      await refresh();
      if (added.length) flash(`Stored ${added.length} file${added.length === 1 ? "" : "s"} in browser preview`);
    } catch (error) {
      setNotice(String(error));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (file: StoredFile) => {
    setBusy(true);
    try {
      setFiles(await bridge.storeRemove(file.id));
      flash(`Removed ${file.name}`);
    } catch (error) {
      setNotice(String(error));
    } finally {
      setBusy(false);
    }
  };
  const browserDragStart = (e: DragEvent<HTMLDivElement>, file: StoredFile) => {
    if (!IS_MOCK) return;
    const url = bridge.storeMockUrl(file.id);
    if (!url) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData("DownloadURL", `${mimeFor(file)}:${file.name}:${url}`);
    e.dataTransfer.setData("text/uri-list", url);
  };
  const nativeDragStart = (e: PointerEvent<HTMLDivElement>, file: StoredFile) => {
    if (IS_MOCK || e.button !== 0) return;
    void bridge.storeDragOut(file.id).catch((error) => setNotice(String(error)));
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setHover(false);
    if (IS_MOCK) void importBrowserFiles(Array.from(e.dataTransfer.files));
  };
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (IS_MOCK) e.dataTransfer.dropEffect = "copy";
    setHover(true);
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHover(false);
  };
  return (
    <div className="tc-store" data-hover={hover} onDragEnter={onDragOver} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <div className="tc-store__head">
        <div className="tc-store__title">
          <Orb size={54} mood={files.length ? "happy" : "idle"} />
          <div><h1>Store</h1><p>Drop any file here · drag it out whenever you need it</p></div>
        </div>
        <span className="tc-store__count">{files.length} item{files.length === 1 ? "" : "s"} · kept on this PC</span>
      </div>
      {files.length === 0 ? (
        <div className="tc-store__empty">
          <div className="tc-store__dropicon"><TCIcon name="tray" size={34} /></div>
          <b>Drop files to store them</b>
          <span>Any file type. They stay on this PC and can be dragged back out to Explorer, the desktop or any app.</span>
        </div>
      ) : (
        <div className="tc-store__grid">
          {files.map((f) => (
            <div key={f.id} className="tc-file" draggable={IS_MOCK} onDragStart={(e) => browserDragStart(e, f)} onPointerDown={(e) => nativeDragStart(e, f)} title="Drag out to copy this file anywhere">
              <span className="tc-file__ext">{f.kind ? f.kind.slice(0, 4).toUpperCase() : "FILE"}</span>
              <span className="tc-file__meta"><b title={f.name}>{f.name}</b><small>{fmtSize(f.size)}{f.kind ? ` · ${f.kind}` : ""} · {when(f.stored_at_ms)}</small></span>
              <span className="tc-file__drag" aria-hidden="true"><TCIcon name="move" size={17} /></span>
              <button type="button" className="tc-file__remove" aria-label={`Remove ${f.name}`} title="Remove from Store" disabled={busy} onPointerDown={(e) => e.stopPropagation()} onClick={() => void remove(f)}><TCIcon name="trash" size={15} /></button>
            </div>
          ))}
        </div>
      )}
      <div className="tc-store__foot">
        <span>{notice || (hover ? "Release to store the dropped files" : IS_MOCK ? "Browser preview · dropped files stay in this tab only" : "Files are copied into Bloop's local Store folder")}</span>
        {files.length > 0 && <span className="tc-store__legend"><TCIcon name="move" size={14} /> Drag a row out to copy it anywhere</span>}
      </div>
      {hover && <div className="tc-store__overlay"><TCIcon name="tray" size={36} /><b>Drop to store</b><span>Any file type</span></div>}
    </div>
  );
}

