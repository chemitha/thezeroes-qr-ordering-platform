import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { IosSheet } from '../IosSheet';

export interface CropRect {
  x: number;
  y: number;
  size: number;
}

interface YoutubeStudioCropModalProps {
  src: string | null;
  initialCrop?: CropRect | null;
  onClose: () => void;
  onDone: (croppedWebpDataUrl: string, crop: CropRect) => void;
}

type DragMode =
  | { kind: 'move'; startX: number; startY: number; origX: number; origY: number }
  | { kind: 'nw' | 'ne' | 'sw' | 'se'; startX: number; startY: number; origX: number; origY: number; origSize: number };

const BOX_PX = 280;
const MIN_CROP = 72;

/**
 * YouTube Studio-style "Customize picture" cropper:
 * Full image with darkened outer mask, draggable square + 4 corner resize handles,
 * and a circular preview ring inside.
 */
export function YoutubeStudioCropModal({
  src,
  initialCrop,
  onClose,
  onDone,
}: YoutubeStudioCropModalProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [crop, setCrop] = useState<CropRect>({ x: 24, y: 24, size: BOX_PX - 48 });
  const dragRef = useRef<DragMode | null>(null);

  useEffect(() => {
    if (src) {
      setCrop(initialCrop ?? { x: 24, y: 24, size: BOX_PX - 48 });
    }
  }, [src, initialCrop]);

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;

    if (drag.kind === 'move') {
      setCrop((cur) => ({
        ...cur,
        x: Math.max(0, Math.min(BOX_PX - cur.size, drag.origX + dx)),
        y: Math.max(0, Math.min(BOX_PX - cur.size, drag.origY + dy)),
      }));
      return;
    }

    const delta = Math.abs(dx) > Math.abs(dy) ? dx : dy;
    let nextX = drag.origX;
    let nextY = drag.origY;
    let nextSize = drag.origSize;

    if (drag.kind === 'se') {
      nextSize = Math.max(MIN_CROP, Math.min(BOX_PX - drag.origX, BOX_PX - drag.origY, drag.origSize + delta));
    } else if (drag.kind === 'nw') {
      const maxShrink = drag.origSize - MIN_CROP;
      const maxGrow = Math.min(drag.origX, drag.origY);
      const d = Math.max(-maxGrow, Math.min(maxShrink, delta));
      nextX = drag.origX + d;
      nextY = drag.origY + d;
      nextSize = drag.origSize - d;
    } else if (drag.kind === 'ne') {
      const d = Math.max(-drag.origY, Math.min(drag.origSize - MIN_CROP, -dy));
      nextY = drag.origY + d;
      nextSize = Math.min(BOX_PX - drag.origX, drag.origSize - d);
    } else if (drag.kind === 'sw') {
      const d = Math.max(-drag.origX, Math.min(drag.origSize - MIN_CROP, dx));
      nextX = drag.origX + d;
      nextSize = Math.min(BOX_PX - drag.origY, drag.origSize - d);
    }

    setCrop({ x: nextX, y: nextY, size: nextSize });
  };

  const handleDone = () => {
    const img = imgRef.current;
    if (!img || !src) return;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Map crop square from BOX_PX x BOX_PX object-contain space to natural image coordinates
    const natW = img.naturalWidth || BOX_PX;
    const natH = img.naturalHeight || BOX_PX;
    const scale = Math.min(BOX_PX / natW, BOX_PX / natH);
    const drawnW = natW * scale;
    const drawnH = natH * scale;
    const offsetX = (BOX_PX - drawnW) / 2;
    const offsetY = (BOX_PX - drawnH) / 2;

    const sx = Math.max(0, (crop.x - offsetX) / scale);
    const sy = Math.max(0, (crop.y - offsetY) / scale);
    const sSize = Math.max(16, crop.size / scale);

    ctx.clearRect(0, 0, 256, 256);
    ctx.drawImage(img, sx, sy, sSize, sSize, 0, 0, 256, 256);
    onDone(canvas.toDataURL('image/webp', 0.86), crop);
  };

  return (
    <IosSheet
      open={Boolean(src)}
      onClose={onClose}
      ariaLabel="Customize picture"
      maxWidthClass="sm:max-w-md"
    >
      {src && (
        <div className="p-5 sm:p-6 safe-bottom space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-black">Customize picture</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close picture editor"
              className="w-8 h-8 rounded-full bg-[#767680]/12 flex items-center justify-center text-black cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div
            onPointerMove={onPointerMove}
            onPointerUp={() => {
              dragRef.current = null;
            }}
            onPointerLeave={() => {
              dragRef.current = null;
            }}
            style={{ width: BOX_PX, height: BOX_PX }}
            className="relative mx-auto bg-neutral-900 overflow-hidden select-none touch-none rounded-lg"
          >
            <img
              ref={imgRef}
              src={src}
              alt="Crop source"
              draggable={false}
              className="w-full h-full object-contain pointer-events-none"
            />

            {/* Draggable Square Crop Box + Darkened Outer Mask */}
            <div
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                dragRef.current = {
                  kind: 'move',
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: crop.x,
                  origY: crop.y,
                };
              }}
              style={{
                left: crop.x,
                top: crop.y,
                width: crop.size,
                height: crop.size,
                boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.58)',
              }}
              className="absolute border-2 border-[#0A84FF] cursor-move"
            >
              {/* Circular Avatar Preview Ring */}
              <div className="w-full h-full rounded-full border border-[#0A84FF]/80 pointer-events-none" />

              {/* 4 Corner Resize Handles */}
              {(
                [
                  { kind: 'nw', pos: '-top-1.5 -left-1.5 cursor-nwse-resize' },
                  { kind: 'ne', pos: '-top-1.5 -right-1.5 cursor-nesw-resize' },
                  { kind: 'sw', pos: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                  { kind: 'se', pos: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
                ] as const
              ).map((h) => (
                <div
                  key={h.kind}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    dragRef.current = {
                      kind: h.kind,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: crop.x,
                      origY: crop.y,
                      origSize: crop.size,
                    };
                  }}
                  className={`absolute w-3 h-3 bg-white border border-[#0A84FF] ${h.pos}`}
                />
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black cursor-pointer ios-press"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDone}
              className="h-10 px-6 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer ios-press"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </IosSheet>
  );
}
