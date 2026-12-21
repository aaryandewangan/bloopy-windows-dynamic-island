import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from "react";

import { Icon, type IconName } from "./icons";

export interface PageDef {
  id: string;
  label: string;
  icon: IconName;
}

interface PageSliderProps {
  pages: PageDef[];
  activeId: string;
  onChange: (id: string) => void;
}

const THUMB = 34;
const PAD = 8;

/**
 * Vertical slider navigation. Drag the thumb (or press anywhere on the track,
 * use the wheel, or arrow keys) to slide between pages instead of clicking a
 * list of sidebar tabs. A floating label names the page while you drag.
 */
export function PageSlider({ pages, activeId, onChange }: PageSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const activeIndex = Math.max(0, pages.findIndex((page) => page.id === activeId));
  const last = Math.max(1, pages.length - 1);
  const fraction = drag !== null ? drag : activeIndex / last;
  const dragging = useRef(false);

  const choose = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(pages.length - 1, index));
      const page = pages[clamped];
      if (page && page.id !== activeId) onChange(page.id);
    },
    [activeId, onChange, pages],
  );

  const fractionAt = (clientY: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= THUMB + PAD * 2) return 0;
    const inner = rect.height - THUMB - PAD * 2;
    const y = clientY - rect.top - PAD - THUMB / 2;
    return Math.max(0, Math.min(1, y / inner));
  };

  const moveTo = (clientY: number) => {
    const next = fractionAt(clientY);
    setDrag(next);
    choose(Math.round(next * last));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragging.current = true;
    moveTo(event.clientY);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (dragging.current) moveTo(event.clientY);
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDrag(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let target: number | null = null;
    if (event.key === "ArrowUp" || event.key === "ArrowLeft") target = activeIndex - 1;
    else if (event.key === "ArrowDown" || event.key === "ArrowRight") target = activeIndex + 1;
    else if (event.key === "Home") target = 0;
    else if (event.key === "End") target = pages.length - 1;
    if (target === null) return;
    event.preventDefault();
    choose(target);
  };

  const onWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (Math.abs(event.deltaY) < 4) return;
    choose(activeIndex + (event.deltaY > 0 ? 1 : -1));
  };

  const current = pages[activeIndex];
  const thumbTop = `calc(${PAD}px + (100% - ${THUMB + PAD * 2}px) * ${fraction})`;

  return (
    <div
      className="page-slider"
      data-dragging={drag !== null}
      role="slider"
      tabIndex={0}
      aria-label="Switch page"
      aria-orientation="vertical"
      aria-valuemin={1}
      aria-valuemax={pages.length}
      aria-valuenow={activeIndex + 1}
      aria-valuetext={current?.label ?? ""}
      onKeyDown={onKeyDown}
      onWheel={onWheel}
    >
      <div
        className="page-slider__track"
        ref={trackRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {pages.map((page, index) => (
          <span
            key={page.id}
            className="page-slider__tick"
            style={{ top: `calc(${PAD + THUMB / 2}px + (100% - ${THUMB + PAD * 2}px) * ${index / last})` }}
            aria-hidden="true"
            data-active={index === activeIndex}
          />
        ))}
        <span className="page-slider__thumb" style={{ top: thumbTop }} aria-hidden="true">
          {current && <Icon name={current.icon} size={17} />}
        </span>
      </div>
      <span className="page-slider__label" aria-hidden="true">
        {current?.label}
      </span>
    </div>
  );
}
