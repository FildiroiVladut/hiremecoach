"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { outputSide, PHOTO_QUALITY, sourceRect, type Crop } from "@/lib/tailor/photo";

const VIEW = 280;

/**
 * The CV photo's square crop (r4 F3): drag to move, slider to zoom; "Folosește"
 * draws the square on a canvas, at most 400×400, as a JPEG data URL. All in
 * the browser: the picture is never sent anywhere until a version is saved.
 */
export function PhotoCrop({ file, onDone, onCancel }: { file: File; onDone: (dataUrl: string) => void; onCancel: () => void }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [error, setError] = useState(false);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, x: 0, y: 0 });
  const view = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const i = new Image();
    i.onload = () => setImg(i);
    i.onerror = () => setError(true);
    i.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    const c = view.current?.getContext("2d");
    if (!c || !img) return;
    const r = sourceRect(img.naturalWidth, img.naturalHeight, crop);
    c.clearRect(0, 0, VIEW, VIEW);
    c.drawImage(img, r.sx, r.sy, r.side, r.side, 0, 0, VIEW, VIEW);
  }, [img, crop]);

  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { px: e.clientX, py: e.clientY, x: crop.x, y: crop.y };
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d || !img) return;
    // Dragging the picture right shows more of its left: the square moves the other way.
    const r = sourceRect(img.naturalWidth, img.naturalHeight, crop);
    const freeX = (img.naturalWidth - r.side) / 2 || 1;
    const freeY = (img.naturalHeight - r.side) / 2 || 1;
    const k = r.side / VIEW;
    const clamp = (v: number) => Math.min(Math.max(v, -1), 1);
    setCrop((c) => ({ ...c, x: clamp(d.x - ((e.clientX - d.px) * k) / freeX), y: clamp(d.y - ((e.clientY - d.py) * k) / freeY) }));
  };
  const use = () => {
    if (!img) return;
    const r = sourceRect(img.naturalWidth, img.naturalHeight, crop);
    const side = outputSide(r.side);
    const out = document.createElement("canvas");
    out.width = side;
    out.height = side;
    out.getContext("2d")!.drawImage(img, r.sx, r.sy, r.side, r.side, 0, 0, side, side);
    onDone(out.toDataURL("image/jpeg", PHOTO_QUALITY));
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="crop-title" className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex flex-col gap-4 border border-line bg-[#131314] p-5">
        <p id="crop-title" className="caption m-0">
          Poza din CV · trage ca s-o așezi
        </p>
        {error ? (
          <p className="m-0 text-sm text-body">Nu pot citi fișierul ăsta ca imagine. Încearcă un JPG sau PNG.</p>
        ) : (
          <canvas
            ref={view}
            width={VIEW}
            height={VIEW}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={() => (drag.current = null)}
            className="cursor-grab touch-none bg-[#0a0a0a] active:cursor-grabbing"
            style={{ width: VIEW, height: VIEW }}
            aria-label="Previzualizarea pozei"
          />
        )}
        <label className="label">
          Zoom
          <input type="range" min={1} max={3} step={0.01} value={crop.zoom} onChange={(e) => setCrop((c) => ({ ...c, zoom: Number(e.target.value) }))} className="w-full accent-[#ebe8e1]" />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onCancel}>
            Renunță
          </button>
          <button type="button" className="btn-primary" disabled={!img} onClick={use}>
            Folosește
          </button>
        </div>
      </div>
    </div>
  );
}
