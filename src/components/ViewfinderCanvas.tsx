import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FilterParamValues, OPTICAL_FILTERS, OpticalFilterSpec } from '../optics/filters';
import { KineticTestFeed } from '../optics/KineticTestFeed';
import { KromaPluginManifest } from '../optics/plugins';
import {
  buildQuadGridLines,
  Point2D,
  RoomMetrologyResult,
} from '../optics/roomMetrology';
import { WebGLOpticsEngine } from '../optics/WebGLOpticsEngine';

export type SourceMode = 'studio' | 'camera' | 'upload';
export type AspectPreset = '4:3' | '16:9' | '1:1';
export type ReticleMode = 'off' | 'thirds' | 'crosshair';

interface ViewfinderCanvasProps {
  filterId: string;
  params: FilterParamValues;
  sourceMode: SourceMode;
  facingMode: 'user' | 'environment';
  mirror: boolean;
  aspectPreset: AspectPreset;
  reticle: ReticleMode;
  compareMode: boolean;
  splitRatio: number;
  onSplitChange: (ratio: number) => void;
  uploadedMedia: {
    type: 'image' | 'video';
    element: HTMLImageElement | HTMLVideoElement;
    width: number;
    height: number;
  } | null;
  cameraError: string | null;
  onCameraReady: () => void;
  onCameraError: (message: string) => void;
  flashPulseKey: number;
  countdownValue: number | null;
  reseedTrigger: number;
  roomCorners: [Point2D, Point2D, Point2D, Point2D];
  onRoomCornersChange: (corners: [Point2D, Point2D, Point2D, Point2D]) => void;
  roomMetrology: RoomMetrologyResult;
  customPlugins: KromaPluginManifest[];
  allFilters: OpticalFilterSpec[];
  onEngineReady: (captureFn: () => { dataUrl: string; width: number; height: number } | null) => void;
  onRawFrameReady: (rawFn: () => string | null) => void;
}

const ASPECT_DIMENSIONS: Record<AspectPreset, { width: number; height: number; cssClass: string }> = {
  '4:3': { width: 1024, height: 768, cssClass: 'aspect-[4/3]' },
  '16:9': { width: 1280, height: 720, cssClass: 'aspect-video' },
  '1:1': { width: 960, height: 960, cssClass: 'aspect-square' },
};

const CORNER_LABELS = ['A', 'B', 'C', 'D'] as const;

export const ViewfinderCanvas: React.FC<ViewfinderCanvasProps> = ({
  filterId,
  params,
  sourceMode,
  facingMode,
  mirror,
  aspectPreset,
  reticle,
  compareMode,
  splitRatio,
  onSplitChange,
  uploadedMedia,
  cameraError,
  onCameraReady,
  onCameraError,
  flashPulseKey,
  countdownValue,
  reseedTrigger,
  roomCorners,
  onRoomCornersChange,
  roomMetrology,
  customPlugins,
  allFilters,
  onEngineReady,
  onRawFrameReady,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<WebGLOpticsEngine | null>(null);
  const studioFeedRef = useRef<KineticTestFeed | null>(null);
  const activeSourceRef = useRef<{
    el: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
    w: number;
    h: number;
    mirror: boolean;
  } | null>(null);

  const latestPropsRef = useRef({
    filterId,
    params,
    sourceMode,
    mirror,
    compareMode,
    splitRatio,
    uploadedMedia,
    roomCorners,
    roomMetrology,
  });
  latestPropsRef.current = {
    filterId,
    params,
    sourceMode,
    mirror,
    compareMode,
    splitRatio,
    uploadedMedia,
    roomCorners,
    roomMetrology,
  };

  const [webglError, setWebglError] = useState<string | null>(null);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [draggingCornerIndex, setDraggingCornerIndex] = useState<number | null>(null);
  const [flashVisible, setFlashVisible] = useState(false);

  const dims = ASPECT_DIMENSIONS[aspectPreset];
  const activeFilter = allFilters.find((f) => f.id === filterId) ?? OPTICAL_FILTERS[0];
  const isSpatialRoom = filterId === 'spatial-room';

  const gridLines = useMemo(
    () => (isSpatialRoom ? buildQuadGridLines(roomCorners, 4) : []),
    [isSpatialRoom, roomCorners]
  );

  // Trigger subtle shutter flash animation
  useEffect(() => {
    if (flashPulseKey === 0) return;
    setFlashVisible(true);
    const timer = window.setTimeout(() => setFlashVisible(false), 160);
    return () => window.clearTimeout(timer);
  }, [flashPulseKey]);

  // Reseed reaction-diffusion buffer on request
  useEffect(() => {
    if (reseedTrigger > 0) {
      engineRef.current?.seedReactionDiffusion();
    }
  }, [reseedTrigger]);

  // Sync newly imported/edited custom shader plugins into live engine
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    for (const plugin of customPlugins) {
      engine.registerCustomShader(plugin.id, plugin.fragmentShader);
    }
  }, [customPlugins]);

  // Initialize WebGL Engine & Studio Kinetic Feed
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    try {
      const engine = new WebGLOpticsEngine(canvas);
      for (const plugin of customPlugins) {
        engine.registerCustomShader(plugin.id, plugin.fragmentShader);
      }
      const feed = new KineticTestFeed(960, 720);
      engineRef.current = engine;
      studioFeedRef.current = feed;
      setWebglError(null);

      // Clean raw-frame snapshot helper for Gemini Vision room analysis
      onRawFrameReady(() => {
        const src = activeSourceRef.current;
        const c = canvasRef.current;
        if (!src || !c) return null;

        const tmp = document.createElement('canvas');
        tmp.width = Math.min(c.width, 960);
        tmp.height = Math.round((tmp.width * c.height) / c.width);
        const ctx = tmp.getContext('2d');
        if (!ctx) return null;

        const srcAspect = src.w / Math.max(src.h, 1);
        const dstAspect = tmp.width / tmp.height;
        let drawW = tmp.width;
        let drawH = tmp.height;
        let offsetX = 0;
        let offsetY = 0;

        if (srcAspect > dstAspect) {
          drawW = tmp.height * srcAspect;
          offsetX = (tmp.width - drawW) * 0.5;
        } else {
          drawH = tmp.width / srcAspect;
          offsetY = (tmp.height - drawH) * 0.5;
        }

        ctx.save();
        if (src.mirror) {
          ctx.translate(tmp.width, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(src.el, offsetX, offsetY, drawW, drawH);
        ctx.restore();

        return tmp.toDataURL('image/jpeg', 0.88);
      });

      // Full-resolution PNG capture (composites spatial metrology overlay when active)
      onEngineReady(() => {
        const c = canvasRef.current;
        if (!c) return null;
        const state = latestPropsRef.current;
        if (state.filterId !== 'spatial-room') {
          return {
            dataUrl: c.toDataURL('image/png'),
            width: c.width,
            height: c.height,
          };
        }

        const out = document.createElement('canvas');
        out.width = c.width;
        out.height = c.height;
        const ctx = out.getContext('2d');
        if (!ctx) {
          return { dataUrl: c.toDataURL('image/png'), width: c.width, height: c.height };
        }
        ctx.drawImage(c, 0, 0);

        const pts = state.roomCorners.map((p) => ({ x: p.x * out.width, y: p.y * out.height }));
        ctx.fillStyle = 'rgba(242, 183, 5, 0.14)';
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[1].x, pts[1].y);
        ctx.lineTo(pts[2].x, pts[2].y);
        ctx.lineTo(pts[3].x, pts[3].y);
        ctx.closePath();
        ctx.fill();

        const lines = buildQuadGridLines(state.roomCorners, 4);
        ctx.strokeStyle = 'rgba(242, 183, 5, 0.45)';
        ctx.lineWidth = 1.5;
        for (const l of lines) {
          ctx.beginPath();
          ctx.moveTo(l.x1 * out.width, l.y1 * out.height);
          ctx.lineTo(l.x2 * out.width, l.y2 * out.height);
          ctx.stroke();
        }

        ctx.strokeStyle = '#F2B705';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[1].x, pts[1].y);
        ctx.lineTo(pts[2].x, pts[2].y);
        ctx.lineTo(pts[3].x, pts[3].y);
        ctx.closePath();
        ctx.stroke();

        const cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) * 0.25;
        const cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) * 0.25;
        const label = `${state.roomMetrology.areaSqMeters} m² (${state.roomMetrology.widthMeters}m × ${state.roomMetrology.lengthMeters}m)`;
        ctx.font = '600 22px "IBM Plex Mono", monospace';
        const metrics = ctx.measureText(label);
        const padX = 16;
        const boxW = metrics.width + padX * 2;
        const boxH = 40;
        ctx.fillStyle = 'rgba(5, 5, 5, 0.85)';
        ctx.fillRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH);
        ctx.strokeStyle = '#F2B705';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH);
        ctx.fillStyle = '#F2B705';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, cx, cy);

        return {
          dataUrl: out.toDataURL('image/png'),
          width: out.width,
          height: out.height,
        };
      });

      let rafId = 0;
      const tick = () => {
        const state = latestPropsRef.current;
        let sourceEl: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | null = null;
        let sourceW = 0;
        let sourceH = 0;
        let shouldMirror = false;

        if (state.sourceMode === 'camera' && videoRef.current) {
          const vid = videoRef.current;
          if (vid.readyState >= 2 && vid.videoWidth > 0) {
            sourceEl = vid;
            sourceW = vid.videoWidth;
            sourceH = vid.videoHeight;
            shouldMirror = state.mirror;
          }
        } else if (state.sourceMode === 'upload' && state.uploadedMedia) {
          const media = state.uploadedMedia;
          if (media.type === 'video') {
            const vid = media.element as HTMLVideoElement;
            if (vid.readyState >= 2 && vid.videoWidth > 0) {
              sourceEl = vid;
              sourceW = vid.videoWidth;
              sourceH = vid.videoHeight;
            }
          } else {
            sourceEl = media.element;
            sourceW = media.width;
            sourceH = media.height;
          }
        }

        if (!sourceEl) {
          feed.renderFrame(state.filterId === 'spatial-room' ? 'room' : 'abstract');
          sourceEl = feed.canvas;
          sourceW = feed.canvas.width;
          sourceH = feed.canvas.height;
        }

        activeSourceRef.current = {
          el: sourceEl,
          w: sourceW,
          h: sourceH,
          mirror: shouldMirror,
        };

        engine.render({
          source: sourceEl,
          sourceWidth: sourceW,
          sourceHeight: sourceH,
          mirror: shouldMirror,
          filterId: state.filterId,
          params: state.params,
          splitRatio: state.compareMode ? state.splitRatio : 0,
        });

        rafId = window.requestAnimationFrame(tick);
      };

      rafId = window.requestAnimationFrame(tick);

      return () => {
        window.cancelAnimationFrame(rafId);
        engine.dispose();
        engineRef.current = null;
      };
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'Unable to initialize WebGL optical engine.');
    }
  }, [onEngineReady, onRawFrameReady]);

  // Manage live webcam stream when sourceMode === 'camera'
  useEffect(() => {
    if (sourceMode !== 'camera') {
      if (videoRef.current && videoRef.current.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream;
        stream.getTracks().forEach((t) => t.stop());
        videoRef.current.srcObject = null;
      }
      return;
    }

    let cancelled = false;
    let activeStream: MediaStream | null = null;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        onCameraError('Camera access is not supported in this browser context.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode,
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        activeStream = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        onCameraReady();
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof Error
              ? err.name === 'NotAllowedError'
                ? 'Camera permission was declined. You can continue using the Kinetic Studio feed or upload a photo.'
                : 'No live camera detected. Using the Kinetic Studio feed or uploaded media instead.'
              : 'Camera unavailable.';
          onCameraError(msg);
        }
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      if (activeStream) {
        activeStream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [sourceMode, facingMode, onCameraReady, onCameraError]);

  const updateSplitFromPointer = (clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(0.95, Math.max(0.05, (clientX - rect.left) / rect.width));
    onSplitChange(ratio);
  };

  const updateCornerFromPointer = (idx: number, clientX: number, clientY: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = Math.min(0.98, Math.max(0.02, (clientX - rect.left) / rect.width));
    const y = Math.min(0.96, Math.max(0.04, (clientY - rect.top) / rect.height));
    const next: [Point2D, Point2D, Point2D, Point2D] = [...roomCorners] as [
      Point2D,
      Point2D,
      Point2D,
      Point2D,
    ];
    next[idx] = { x, y };
    onRoomCornersChange(next);
  };

  // Centroid & edge midpoints for Smart Room Area SVG labels
  const centerPos = useMemo(() => {
    const x = (roomCorners[0].x + roomCorners[1].x + roomCorners[2].x + roomCorners[3].x) * 0.25;
    const y = (roomCorners[0].y + roomCorners[1].y + roomCorners[2].y + roomCorners[3].y) * 0.25;
    return { x, y };
  }, [roomCorners]);

  const refEdgeMid = useMemo(
    () => ({
      x: (roomCorners[0].x + roomCorners[1].x) * 0.5,
      y: (roomCorners[0].y + roomCorners[1].y) * 0.5,
    }),
    [roomCorners]
  );

  const sideEdgeMid = useMemo(
    () => ({
      x: (roomCorners[1].x + roomCorners[2].x) * 0.5,
      y: (roomCorners[1].y + roomCorners[2].y) * 0.5,
    }),
    [roomCorners]
  );

  return (
    <div className="relative w-full">
      <video ref={videoRef} playsInline muted className="hidden" />

      <div
        ref={containerRef}
        onPointerDown={(e) => {
          if (!compareMode) return;
          setDraggingSplit(true);
          updateSplitFromPointer(e.clientX);
        }}
        onPointerMove={(e) => {
          if (draggingCornerIndex !== null) {
            updateCornerFromPointer(draggingCornerIndex, e.clientX, e.clientY);
            return;
          }
          if (!compareMode || !draggingSplit) return;
          updateSplitFromPointer(e.clientX);
        }}
        onPointerUp={() => {
          setDraggingSplit(false);
          setDraggingCornerIndex(null);
        }}
        onPointerLeave={() => {
          setDraggingSplit(false);
          setDraggingCornerIndex(null);
        }}
        className={`relative mx-auto w-full max-h-[68vh] overflow-hidden rounded-xl border border-white/10 bg-[#0A0A0C] shadow-2xl ${dims.cssClass} ${
          compareMode ? 'cursor-ew-resize select-none' : ''
        }`}
      >
        <canvas
          ref={canvasRef}
          width={dims.width}
          height={dims.height}
          className="h-full w-full object-contain block"
        />

        {/* Interactive 4-Corner Spatial Room Metrology Overlay */}
        {isSpatialRoom && !compareMode && (
          <div className="pointer-events-none absolute inset-0 z-10">
            <svg
              viewBox="0 0 1000 1000"
              preserveAspectRatio="none"
              className="h-full w-full block"
            >
              <polygon
                points={roomCorners
                  .map((p) => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`)
                  .join(' ')}
                fill="rgba(242, 183, 5, 0.13)"
                stroke="#F2B705"
                strokeWidth="2.5"
                vectorEffect="non-scaling-stroke"
              />
              {gridLines.map((line, i) => (
                <line
                  key={i}
                  x1={line.x1 * 1000}
                  y1={line.y1 * 1000}
                  x2={line.x2 * 1000}
                  y2={line.y2 * 1000}
                  stroke="rgba(242, 183, 5, 0.45)"
                  strokeWidth="1.25"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              {/* Highlight calibrated reference edge A-B */}
              <line
                x1={roomCorners[0].x * 1000}
                y1={roomCorners[0].y * 1000}
                x2={roomCorners[1].x * 1000}
                y2={roomCorners[1].y * 1000}
                stroke="#38BDF8"
                strokeWidth="3.5"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            {/* Edge Dimension Callouts */}
            <div
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded bg-[#050505]/85 border border-sky-400/50 px-2 py-0.5 text-[11px] font-mono text-sky-300 whitespace-nowrap"
              style={{ left: `${refEdgeMid.x * 100}%`, top: `${refEdgeMid.y * 100}%` }}
            >
              Ref A–B: {roomMetrology.widthMeters}m
            </div>

            <div
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded bg-[#050505]/85 border border-[#F2B705]/40 px-2 py-0.5 text-[11px] font-mono text-[#F2B705] whitespace-nowrap"
              style={{ left: `${sideEdgeMid.x * 100}%`, top: `${sideEdgeMid.y * 100}%` }}
            >
              {roomMetrology.lengthMeters}m
            </div>

            {/* Live Center Area Readout */}
            <div
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-lg border border-[#F2B705]/70 bg-[#050505]/90 px-3 py-1.5 text-center shadow-lg backdrop-blur-sm"
              style={{ left: `${centerPos.x * 100}%`, top: `${centerPos.y * 100}%` }}
            >
              <p className="font-mono text-sm sm:text-base font-semibold text-[#F2B705] whitespace-nowrap">
                {roomMetrology.areaSqMeters} m²
              </p>
              <p className="font-mono text-[10px] text-zinc-300 whitespace-nowrap">
                {roomMetrology.widthMeters}m × {roomMetrology.lengthMeters}m · {roomMetrology.areaSqFeet} ft²
              </p>
            </div>

            {/* 4 Draggable Perspective Corner Handles */}
            {roomCorners.map((pt, idx) => (
              <button
                key={CORNER_LABELS[idx]}
                type="button"
                aria-label={`Drag corner ${CORNER_LABELS[idx]}`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDraggingCornerIndex(idx);
                }}
                onPointerMove={(e) => {
                  if (draggingCornerIndex !== idx) return;
                  e.stopPropagation();
                  updateCornerFromPointer(idx, e.clientX, e.clientY);
                }}
                onPointerUp={(e) => {
                  if (draggingCornerIndex === idx) {
                    e.stopPropagation();
                    setDraggingCornerIndex(null);
                  }
                }}
                className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full touch-none cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
              >
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full border-2 text-[11px] font-mono font-semibold shadow-md transition-transform ${
                    draggingCornerIndex === idx
                      ? 'scale-125 border-white bg-[#F2B705] text-[#050505]'
                      : 'border-[#F2B705] bg-[#050505]/90 text-[#F2B705] hover:scale-110'
                  }`}
                >
                  {CORNER_LABELS[idx]}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Optical Composition Reticle */}
        {reticle === 'thirds' && (
          <div className="pointer-events-none absolute inset-0">
            <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/15" />
            <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/15" />
            <div className="absolute top-1/3 left-0 right-0 h-px bg-white/15" />
            <div className="absolute top-2/3 left-0 right-0 h-px bg-white/15" />
          </div>
        )}
        {reticle === 'crosshair' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="relative h-14 w-14 border border-white/25 rounded-full flex items-center justify-center">
              <div className="h-px w-20 bg-white/25 absolute" />
              <div className="w-px h-20 bg-white/25 absolute" />
              <div className="h-1.5 w-1.5 rounded-full bg-[#F2B705]" />
            </div>
          </div>
        )}

        {/* A/B Split-Screen Wipe Divider */}
        {compareMode && (
          <div
            className="pointer-events-none absolute top-0 bottom-0 z-10 w-px bg-[#F2B705]"
            style={{ left: `${splitRatio * 100}%` }}
          >
            <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full border border-[#F2B705] bg-[#050505]/90 text-[11px] font-mono font-medium text-[#F2B705] shadow-lg">
              A|B
            </div>
            <span className="absolute top-3 right-3 rounded bg-black/75 px-2 py-0.5 text-[11px] font-mono text-zinc-200 whitespace-nowrap">
              Original
            </span>
            <span className="absolute top-3 left-3 rounded bg-black/75 px-2 py-0.5 text-[11px] font-mono text-[#F2B705] whitespace-nowrap">
              {activeFilter.name}
            </span>
          </div>
        )}

        {/* Subtle Bottom Measured Scrim for Viewfinder Readout */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent px-4 py-3 flex items-end justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-zinc-300">
            <span className="font-medium text-white">{activeFilter.name}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-zinc-400">
              {dims.width}×{dims.height}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-zinc-400">
              {sourceMode === 'camera' && !cameraError
                ? 'Live Sensor'
                : sourceMode === 'upload' && uploadedMedia
                ? 'Imported Media'
                : isSpatialRoom
                ? 'Architectural Test Room'
                : 'Kinetic Studio Feed'}
            </span>
          </div>
          <span className="hidden sm:inline font-mono text-[11px] text-zinc-400">
            {activeFilter.formulaLabel}
          </span>
        </div>

        {/* Countdown Overlay */}
        {countdownValue !== null && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/45 backdrop-blur-[2px]">
            <span className="font-display text-7xl font-bold text-[#F2B705] tabular-nums drop-shadow-lg">
              {countdownValue}
            </span>
          </div>
        )}

        {/* Shutter Flash Pulse */}
        <div
          className={`pointer-events-none absolute inset-0 z-30 bg-white transition-opacity duration-150 ${
            flashVisible ? 'opacity-80' : 'opacity-0'
          }`}
        />

        {/* WebGL Fallback / Camera Notice Banner */}
        {webglError && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#09090B] p-6 text-center">
            <p className="text-base font-medium text-white">Optical Renderer Unavailable</p>
            <p className="mt-2 max-w-md text-sm text-zinc-400">{webglError}</p>
          </div>
        )}

        {sourceMode === 'camera' && cameraError && !webglError && (
          <div className="absolute top-3 left-3 right-3 z-20 rounded-lg border border-amber-500/30 bg-[#0A0A0C]/90 px-3.5 py-2.5 text-xs text-amber-200 backdrop-blur-md">
            {cameraError}
          </div>
        )}
      </div>
    </div>
  );
};
