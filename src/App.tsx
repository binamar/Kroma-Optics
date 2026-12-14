import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Columns2,
  FlipHorizontal,
  Grid3x3,
  ImagePlus,
  Loader2,
  RefreshCw,
  RotateCcw,
  Ruler,
  ScanLine,
  Shuffle,
  Sparkles,
  SwitchCamera,
  Timer,
} from 'lucide-react';
import { ContactSheet } from './components/ContactSheet';
import { FilterAtlas } from './components/FilterAtlas';
import { PluginStudio } from './components/PluginStudio';
import {
  AspectPreset,
  ReticleMode,
  SourceMode,
  ViewfinderCanvas,
} from './components/ViewfinderCanvas';
import {
  FilterParamValues,
  getDefaultParams,
  OPTICAL_FILTERS,
  OpticalFilterSpec,
} from './optics/filters';
import {
  hydratePluginToFilterSpec,
  KromaPluginManifest,
  loadCustomPlugins,
  saveCustomPlugins,
} from './optics/plugins';
import {
  computeRoomMetrology,
  DEFAULT_ROOM_QUAD,
  Point2D,
} from './optics/roomMetrology';
import {
  CapturedShot,
  deleteCapturedShot,
  loadCapturedShots,
  saveCapturedShot,
} from './optics/storage';

type WorkspaceTab = 'viewfinder' | 'plugins' | 'gallery' | 'atlas';
type CategoryFilter = 'All' | OpticalFilterSpec['category'] | 'Custom';

const CATEGORIES: CategoryFilter[] = [
  'All',
  'Spatial',
  'Temporal',
  'Physical',
  'Biological',
  'Spectral',
  'Custom',
];

interface AiRoomAnalysis {
  roomType: string;
  detectedPlane: string;
  estimatedWidthMeters: number;
  estimatedLengthMeters: number;
  estimatedCeilingMeters: number;
  estimatedAreaSqMeters: number;
  confidence: string;
  scaleCueUsed: string;
  summary: string;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('viewfinder');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('All');
  const [activeFilterId, setActiveFilterId] = useState<string>(OPTICAL_FILTERS[0].id);

  const [customPlugins, setCustomPlugins] = useState<KromaPluginManifest[]>(() =>
    loadCustomPlugins()
  );

  const allFilters = useMemo(() => {
    const hydrated = customPlugins.map(hydratePluginToFilterSpec);
    return [...OPTICAL_FILTERS, ...hydrated];
  }, [customPlugins]);

  const [paramsByFilter, setParamsByFilter] = useState<Record<string, FilterParamValues>>(() => {
    const initial: Record<string, FilterParamValues> = {};
    for (const f of OPTICAL_FILTERS) {
      initial[f.id] = getDefaultParams(f);
    }
    for (const p of loadCustomPlugins()) {
      const spec = hydratePluginToFilterSpec(p);
      initial[spec.id] = getDefaultParams(spec);
    }
    return initial;
  });

  const [sourceMode, setSourceMode] = useState<SourceMode>('studio');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [mirror, setMirror] = useState<boolean>(true);
  const [aspectPreset, setAspectPreset] = useState<AspectPreset>('4:3');
  const [reticle, setReticle] = useState<ReticleMode>('off');
  const [compareMode, setCompareMode] = useState<boolean>(false);
  const [splitRatio, setSplitRatio] = useState<number>(0.5);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [timerSeconds, setTimerSeconds] = useState<0 | 3 | 5>(0);
  const [countdownValue, setCountdownValue] = useState<number | null>(null);
  const [flashPulseKey, setFlashPulseKey] = useState<number>(0);
  const [reseedTrigger, setReseedTrigger] = useState<number>(0);

  const [shots, setShots] = useState<CapturedShot[]>([]);
  const [uploadedMedia, setUploadedMedia] = useState<{
    type: 'image' | 'video';
    element: HTMLImageElement | HTMLVideoElement;
    width: number;
    height: number;
    url: string;
  } | null>(null);

  const [roomPlaneMode, setRoomPlaneMode] = useState<'floor' | 'wall'>('floor');
  const [roomRefMeters, setRoomRefMeters] = useState<number>(3.4);
  const [roomCorners, setRoomCorners] = useState<[Point2D, Point2D, Point2D, Point2D]>([
    { x: 0.23, y: 0.62 },
    { x: 0.77, y: 0.62 },
    { x: 0.96, y: 0.96 },
    { x: 0.04, y: 0.96 },
  ]);
  const [aiScanLoading, setAiScanLoading] = useState<boolean>(false);
  const [aiScanError, setAiScanError] = useState<string | null>(null);
  const [aiRoomResult, setAiRoomResult] = useState<AiRoomAnalysis | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const captureFnRef = useRef<(() => { dataUrl: string; width: number; height: number } | null) | null>(
    null
  );
  const rawFrameFnRef = useRef<(() => string | null) | null>(null);
  const countdownIntervalRef = useRef<number | null>(null);

  const activeFilter = useMemo(
    () => allFilters.find((f) => f.id === activeFilterId) ?? OPTICAL_FILTERS[0],
    [allFilters, activeFilterId]
  );

  const activeParams = paramsByFilter[activeFilter.id] ?? getDefaultParams(activeFilter);

  const visibleFilters = useMemo(() => {
    if (categoryFilter === 'All') return allFilters;
    if (categoryFilter === 'Custom') {
      const customIds = new Set(customPlugins.map((p) => p.id));
      return allFilters.filter((f) => customIds.has(f.id));
    }
    return allFilters.filter((f) => f.category === categoryFilter);
  }, [allFilters, categoryFilter, customPlugins]);

  const canvasAspect = aspectPreset === '16:9' ? 16 / 9 : aspectPreset === '1:1' ? 1 : 4 / 3;
  const roomMetrology = useMemo(
    () => computeRoomMetrology(roomCorners, roomRefMeters, canvasAspect),
    [roomCorners, roomRefMeters, canvasAspect]
  );

  useEffect(() => {
    loadCapturedShots().then(setShots);
  }, []);

  useEffect(() => {
    return () => {
      if (uploadedMedia?.url) {
        URL.revokeObjectURL(uploadedMedia.url);
      }
      if (countdownIntervalRef.current) {
        window.clearInterval(countdownIntervalRef.current);
      }
    };
  }, [uploadedMedia]);

  const handleEngineReady = useCallback(
    (fn: () => { dataUrl: string; width: number; height: number } | null) => {
      captureFnRef.current = fn;
    },
    []
  );

  const handleRawFrameReady = useCallback((fn: () => string | null) => {
    rawFrameFnRef.current = fn;
  }, []);

  const handleCameraReady = useCallback(() => {
    setCameraError(null);
  }, []);

  const handleCameraError = useCallback((msg: string) => {
    setCameraError(msg);
  }, []);

  const handleSmartRoomScan = async () => {
    const rawFn = rawFrameFnRef.current;
    if (!rawFn) return;
    const frameDataUrl = rawFn();
    if (!frameDataUrl) return;

    setAiScanLoading(true);
    setAiScanError(null);

    try {
      const res = await fetch('/api/analyze-room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: frameDataUrl,
          mimeType: 'image/jpeg',
          planeMode: roomPlaneMode,
        }),
      });

      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload.error || 'Failed to analyze room frame.');
      }

      if (Array.isArray(payload.quadCorners) && payload.quadCorners.length === 4) {
        const clamped = payload.quadCorners.map((pt: { x: number; y: number }) => ({
          x: Math.min(0.96, Math.max(0.04, Number(pt.x) || 0.5)),
          y: Math.min(0.96, Math.max(0.04, Number(pt.y) || 0.5)),
        })) as [Point2D, Point2D, Point2D, Point2D];
        setRoomCorners(clamped);
      }

      if (
        typeof payload.estimatedWidthMeters === 'number' &&
        payload.estimatedWidthMeters >= 0.4 &&
        payload.estimatedWidthMeters <= 25
      ) {
        setRoomRefMeters(Number(payload.estimatedWidthMeters.toFixed(2)));
      }

      setAiRoomResult(payload as AiRoomAnalysis);
    } catch (err) {
      setAiScanError(err instanceof Error ? err.message : 'Unable to complete room analysis.');
    } finally {
      setAiScanLoading(false);
    }
  };

  const resetRoomQuad = (mode: 'floor' | 'wall') => {
    setRoomPlaneMode(mode);
    if (mode === 'wall') {
      setRoomCorners([
        { x: 0.23, y: 0.17 },
        { x: 0.77, y: 0.17 },
        { x: 0.77, y: 0.62 },
        { x: 0.23, y: 0.62 },
      ]);
    } else {
      setRoomCorners(DEFAULT_ROOM_QUAD);
    }
  };

  const executeCapture = useCallback(async () => {
    const captureFn = captureFnRef.current;
    if (!captureFn) return;
    const frame = captureFn();
    if (!frame) return;

    setFlashPulseKey((k) => k + 1);

    const sourceLabel =
      sourceMode === 'camera' && !cameraError
        ? 'Live Sensor'
        : sourceMode === 'upload' && uploadedMedia
        ? 'Imported Media'
        : 'Kinetic Studio';

    const newShot: CapturedShot = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      dataUrl: frame.dataUrl,
      filterId: activeFilter.id,
      filterName: activeFilter.name,
      params: { ...activeParams },
      width: frame.width,
      height: frame.height,
      sourceLabel,
      createdAt: Date.now(),
    };

    setShots((prev) => [newShot, ...prev]);
    await saveCapturedShot(newShot);
  }, [activeFilter.id, activeFilter.name, activeParams, cameraError, sourceMode, uploadedMedia]);

  const handleShutterClick = useCallback(() => {
    if (countdownValue !== null) {
      if (countdownIntervalRef.current) {
        window.clearInterval(countdownIntervalRef.current);
      }
      setCountdownValue(null);
      return;
    }

    if (timerSeconds === 0) {
      void executeCapture();
      return;
    }

    let remaining: number = timerSeconds;
    setCountdownValue(remaining);
    countdownIntervalRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (countdownIntervalRef.current) {
          window.clearInterval(countdownIntervalRef.current);
          countdownIntervalRef.current = null;
        }
        setCountdownValue(null);
        void executeCapture();
      } else {
        setCountdownValue(remaining);
      }
    }, 1000);
  }, [countdownValue, executeCapture, timerSeconds]);

  // Spacebar shutter shortcut inside Viewfinder
  useEffect(() => {
    if (activeTab !== 'viewfinder') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleShutterClick();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, handleShutterClick]);

  const updateParam = (key: keyof FilterParamValues, val: number) => {
    setParamsByFilter((prev) => ({
      ...prev,
      [activeFilter.id]: {
        ...activeParams,
        [key]: val,
      },
    }));
  };

  const resetActiveParams = () => {
    setParamsByFilter((prev) => ({
      ...prev,
      [activeFilter.id]: getDefaultParams(activeFilter),
    }));
  };

  const randomizeActiveParams = () => {
    const rand = (min: number, max: number) => Number((min + Math.random() * (max - min)).toFixed(2));
    setParamsByFilter((prev) => ({
      ...prev,
      [activeFilter.id]: {
        p1: rand(activeFilter.params[0].min, activeFilter.params[0].max),
        p2: rand(activeFilter.params[1].min, activeFilter.params[1].max),
        p3: rand(activeFilter.params[2].min, activeFilter.params[2].max),
      },
    }));
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);

    if (file.type.startsWith('video/')) {
      const video = document.createElement('video');
      video.src = url;
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.onloadeddata = () => {
        void video.play();
        setUploadedMedia({
          type: 'video',
          element: video,
          width: video.videoWidth || 1280,
          height: video.videoHeight || 720,
          url,
        });
        setSourceMode('upload');
        setActiveTab('viewfinder');
      };
    } else {
      const img = new Image();
      img.onload = () => {
        setUploadedMedia({
          type: 'image',
          element: img,
          width: img.naturalWidth || 1280,
          height: img.naturalHeight || 720,
          url,
        });
        setSourceMode('upload');
        setActiveTab('viewfinder');
      };
      img.src = url;
    }
    e.target.value = '';
  };

  const handleDeleteShot = async (id: string) => {
    setShots((prev) => prev.filter((s) => s.id !== id));
    await deleteCapturedShot(id);
  };

  const handleLoadRecipe = (filterId: string, params: FilterParamValues) => {
    setActiveFilterId(filterId);
    setParamsByFilter((prev) => ({
      ...prev,
      [filterId]: { ...params },
    }));
  };

  const handleInstallPlugin = (plugin: KromaPluginManifest) => {
    setCustomPlugins((prev) => {
      const filtered = prev.filter((p) => p.id !== plugin.id);
      const next = [plugin, ...filtered];
      saveCustomPlugins(next);
      return next;
    });
    const spec = hydratePluginToFilterSpec(plugin);
    setParamsByFilter((prev) => ({
      ...prev,
      [spec.id]: getDefaultParams(spec),
    }));
    setActiveFilterId(spec.id);
  };

  const handleDeletePlugin = (id: string) => {
    setCustomPlugins((prev) => {
      const next = prev.filter((p) => p.id !== id);
      saveCustomPlugins(next);
      return next;
    });
    if (activeFilterId === id) {
      setActiveFilterId(OPTICAL_FILTERS[0].id);
    }
  };

  const toggleLiveCamera = () => {
    if (sourceMode === 'camera') {
      setSourceMode('studio');
      setCameraError(null);
    } else {
      setCameraError(null);
      setSourceMode('camera');
      setActiveTab('viewfinder');
    }
  };

  return (
    <div className="min-h-screen bg-[#050505] text-[#FAFAFA] flex flex-col">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        onChange={handleFileSelected}
        className="hidden"
      />

      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#050505]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6 h-14">
          {/* Zone 1: Single-line brand wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('viewfinder')}
            className="font-display text-lg font-semibold tracking-tight text-white whitespace-nowrap shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2B705] rounded"
          >
            Kroma Optics
          </button>

          {/* Zone 2: Clean single-line navigation links */}
          <nav className="flex items-center gap-6 sm:gap-8 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveTab('viewfinder')}
              className={`min-h-[40px] border-b-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'viewfinder'
                  ? 'border-[#F2B705] text-white'
                  : 'border-transparent text-zinc-400 hover:text-white'
              }`}
            >
              Viewfinder
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('plugins')}
              className={`min-h-[40px] border-b-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'plugins'
                  ? 'border-[#F2B705] text-white'
                  : 'border-transparent text-zinc-400 hover:text-white'
              }`}
            >
              Plugins{customPlugins.length > 0 ? ` (${customPlugins.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('gallery')}
              className={`min-h-[40px] border-b-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'gallery'
                  ? 'border-[#F2B705] text-white'
                  : 'border-transparent text-zinc-400 hover:text-white'
              }`}
            >
              Contact Sheet{shots.length > 0 ? ` (${shots.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('atlas')}
              className={`min-h-[40px] border-b-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'atlas'
                  ? 'border-[#F2B705] text-white'
                  : 'border-transparent text-zinc-400 hover:text-white'
              }`}
            >
              Filter Atlas
            </button>
          </nav>

          {/* Zone 3: 1 Primary CTA */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={toggleLiveCamera}
              className={`inline-flex min-h-[38px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                sourceMode === 'camera'
                  ? 'border border-white/20 bg-white/10 text-white hover:bg-white/15'
                  : 'bg-[#F2B705] text-[#050505] hover:bg-[#f5c42e]'
              }`}
            >
              <Camera className="h-3.5 w-3.5" />
              {sourceMode === 'camera' ? 'Stop Camera' : 'Start Camera'}
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1">
        {activeTab === 'viewfinder' && (
          <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-4 sm:py-5">
            <div className="flex flex-col lg:flex-row lg:items-start gap-6">
              {/* Left / Center Stage: Studio Toolbar + Live Viewfinder + Filter Strip */}
              <div className="flex-1 min-w-0 flex flex-col gap-4">
                {/* Workspace Utility Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {/* Feed Source Segmented Switch */}
                  <div className="inline-flex items-center rounded-lg border border-white/10 bg-[#111114] p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setCameraError(null);
                        setSourceMode('studio');
                      }}
                      className={`min-h-[34px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        sourceMode === 'studio'
                          ? 'bg-white/12 text-white'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Kinetic Studio
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCameraError(null);
                        setSourceMode('camera');
                      }}
                      className={`min-h-[34px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        sourceMode === 'camera'
                          ? 'bg-white/12 text-white'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Live Camera
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        sourceMode === 'upload'
                          ? 'bg-white/12 text-white'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                      Upload Media
                    </button>
                  </div>

                  {/* Optical Framing & Comparison Controls */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center rounded-lg border border-white/10 bg-[#111114] p-1">
                      {(['4:3', '16:9', '1:1'] as AspectPreset[]).map((ratio) => (
                        <button
                          key={ratio}
                          type="button"
                          onClick={() => setAspectPreset(ratio)}
                          className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-mono transition-colors whitespace-nowrap ${
                            aspectPreset === ratio
                              ? 'bg-white/12 text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {ratio}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setReticle((r) =>
                          r === 'off' ? 'thirds' : r === 'thirds' ? 'crosshair' : 'off'
                        )
                      }
                      aria-label="Toggle composition reticle"
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        reticle !== 'off'
                          ? 'border-[#F2B705]/60 bg-[#F2B705]/10 text-[#F2B705]'
                          : 'border-white/10 bg-[#111114] text-zinc-300 hover:text-white'
                      }`}
                    >
                      <Grid3x3 className="h-3.5 w-3.5" />
                      {reticle === 'off'
                        ? 'Grid'
                        : reticle === 'thirds'
                        ? 'Thirds'
                        : 'Crosshair'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setCompareMode((c) => !c)}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        compareMode
                          ? 'border-[#F2B705]/60 bg-[#F2B705]/10 text-[#F2B705]'
                          : 'border-white/10 bg-[#111114] text-zinc-300 hover:text-white'
                      }`}
                    >
                      <Columns2 className="h-3.5 w-3.5" />
                      Compare A/B
                    </button>

                    {sourceMode === 'camera' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setMirror((m) => !m)}
                          aria-label="Mirror camera feed"
                          className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                            mirror
                              ? 'border-white/25 bg-white/10 text-white'
                              : 'border-white/10 bg-[#111114] text-zinc-400 hover:text-white'
                          }`}
                        >
                          <FlipHorizontal className="h-3.5 w-3.5" />
                          Mirror
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setFacingMode((f) => (f === 'user' ? 'environment' : 'user'))
                          }
                          aria-label="Switch front or rear camera"
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#111114] px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:text-white whitespace-nowrap"
                        >
                          <SwitchCamera className="h-3.5 w-3.5" />
                          Flip Lens
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Live Optical Viewfinder Canvas */}
                <ViewfinderCanvas
                  filterId={activeFilter.id}
                  params={activeParams}
                  sourceMode={sourceMode}
                  facingMode={facingMode}
                  mirror={mirror}
                  aspectPreset={aspectPreset}
                  reticle={reticle}
                  compareMode={compareMode}
                  splitRatio={splitRatio}
                  onSplitChange={setSplitRatio}
                  uploadedMedia={uploadedMedia}
                  cameraError={cameraError}
                  onCameraReady={handleCameraReady}
                  onCameraError={handleCameraError}
                  flashPulseKey={flashPulseKey}
                  countdownValue={countdownValue}
                  reseedTrigger={reseedTrigger}
                  roomCorners={roomCorners}
                  onRoomCornersChange={setRoomCorners}
                  roomMetrology={roomMetrology}
                  customPlugins={customPlugins}
                  allFilters={allFilters}
                  onEngineReady={handleEngineReady}
                  onRawFrameReady={handleRawFrameReady}
                />

                {/* Experimental Filter Selector Filmstrip */}
                <div className="rounded-xl border border-white/10 bg-[#0B0B0E] p-3 sm:p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
                    <span className="text-xs font-medium text-zinc-300">
                      Optical Solvers ({visibleFilters.length})
                    </span>
                    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                      {CATEGORIES.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategoryFilter(cat)}
                          className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            categoryFilter === cat
                              ? 'bg-white/12 text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="mt-3 flex gap-2.5 overflow-x-auto pb-1 no-scrollbar">
                    {visibleFilters.map((f, index) => {
                      const selected = f.id === activeFilter.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setActiveFilterId(f.id)}
                          className={`group flex min-w-[164px] shrink-0 flex-col justify-between rounded-lg border p-3 text-left transition-colors ${
                            selected
                              ? 'border-[#F2B705] bg-[#161510]'
                              : 'border-white/10 bg-[#111114] hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                            <span>{f.category}</span>
                            <span className="font-mono text-zinc-500">0{index + 1}</span>
                          </div>
                          <span
                            className={`mt-2 text-sm font-medium truncate ${
                              selected ? 'text-[#F2B705]' : 'text-white'
                            }`}
                          >
                            {f.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right Console: Optical Parameters + Tactile Shutter Deck */}
              <aside className="w-full lg:w-[368px] shrink-0 flex flex-col gap-4">
                {/* Active Optical Filter Readout & Parameter Dials */}
                <div className="rounded-xl border border-white/10 bg-[#0B0B0E] p-5">
                  <div className="flex items-center justify-between gap-3 text-xs text-zinc-400">
                    <span>{activeFilter.category} Optics</span>
                    <span className="font-mono text-zinc-500 truncate">
                      {activeFilter.formulaLabel}
                    </span>
                  </div>

                  <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-white">
                    {activeFilter.name}
                  </h1>
                  <p className="mt-2 text-xs text-zinc-400 leading-relaxed">
                    {activeFilter.principle}
                  </p>

                  {activeFilter.id === 'spatial-room' && (
                    <div className="mt-5 pt-4 border-t border-white/10 space-y-4">
                      {/* Primary Live Room Area Readout */}
                      <div className="rounded-lg border border-[#F2B705]/30 bg-[#14130D] p-3.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs font-medium text-zinc-300">
                            Measured {roomPlaneMode === 'floor' ? 'Floor' : 'Wall'} Area
                          </span>
                          <span className="font-mono text-xs text-zinc-400">
                            FOV ~{roomMetrology.estimatedFovDeg}°
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-baseline gap-2.5">
                          <span className="font-mono text-3xl font-semibold text-[#F2B705]">
                            {roomMetrology.areaSqMeters} m²
                          </span>
                          <span className="font-mono text-xs text-zinc-400">
                            ({roomMetrology.areaSqFeet} ft²)
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-mono text-zinc-300">
                          <span>
                            {roomMetrology.widthMeters}m × {roomMetrology.lengthMeters}m
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Perimeter {roomMetrology.perimeterMeters}m</span>
                        </div>
                      </div>

                      {/* Floor vs Wall Plane Mode */}
                      <div className="grid grid-cols-2 gap-1 rounded-lg border border-white/10 bg-[#121216] p-1">
                        <button
                          type="button"
                          onClick={() => resetRoomQuad('floor')}
                          className={`min-h-[34px] rounded-md text-xs font-medium transition-colors ${
                            roomPlaneMode === 'floor'
                              ? 'bg-white/15 text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          Floor Plane
                        </button>
                        <button
                          type="button"
                          onClick={() => resetRoomQuad('wall')}
                          className={`min-h-[34px] rounded-md text-xs font-medium transition-colors ${
                            roomPlaneMode === 'wall'
                              ? 'bg-white/15 text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          Wall Plane
                        </button>
                      </div>

                      {/* Reference Edge A-B Calibration */}
                      <div>
                        <div className="flex items-center justify-between text-xs mb-1">
                          <label
                            htmlFor="room-ref-edge"
                            className="inline-flex items-center gap-1.5 font-medium text-sky-300"
                          >
                            <Ruler className="h-3.5 w-3.5" />
                            Reference Edge A–B
                          </label>
                          <span className="font-mono text-sky-300">
                            {roomRefMeters.toFixed(2)} m
                          </span>
                        </div>
                        <input
                          id="room-ref-edge"
                          type="range"
                          min={0.5}
                          max={12.0}
                          step={0.05}
                          value={roomRefMeters}
                          onChange={(e) => setRoomRefMeters(parseFloat(e.target.value))}
                          className="optical-slider w-full"
                        />
                        <div className="mt-1.5 flex items-center gap-1.5">
                          {[
                            { label: 'Door 0.9m', val: 0.9 },
                            { label: 'Desk 1.6m', val: 1.6 },
                            { label: 'Wall 3.4m', val: 3.4 },
                            { label: 'Hall 5.0m', val: 5.0 },
                          ].map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => setRoomRefMeters(preset.val)}
                              className="flex-1 rounded border border-white/10 bg-white/5 py-1 text-[10px] font-mono text-zinc-300 hover:border-white/25 hover:text-white whitespace-nowrap"
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* AI Smart Room Scan */}
                      <div>
                        <button
                          type="button"
                          disabled={aiScanLoading}
                          onClick={handleSmartRoomScan}
                          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#F2B705]/60 bg-[#F2B705]/15 px-4 py-2 text-xs font-semibold text-[#F2B705] transition-colors hover:bg-[#F2B705]/25 disabled:opacity-60"
                        >
                          {aiScanLoading ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              Analyzing Room Geometry...
                            </>
                          ) : (
                            <>
                              <ScanLine className="h-4 w-4" />
                              AI Smart Room Scan
                            </>
                          )}
                        </button>

                        {aiScanError && (
                          <p className="mt-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                            {aiScanError}
                          </p>
                        )}

                        {aiRoomResult && !aiScanError && (
                          <div className="mt-2.5 rounded-lg border border-white/10 bg-[#111115] p-3 text-xs space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-white">
                                {aiRoomResult.roomType}
                              </span>
                              <span className="font-mono text-zinc-400">
                                {aiRoomResult.confidence} confidence
                              </span>
                            </div>
                            <div className="font-mono text-zinc-300">
                              AI Estimate: {aiRoomResult.estimatedAreaSqMeters.toFixed(1)} m² ·
                              Ceiling ~{aiRoomResult.estimatedCeilingMeters.toFixed(1)}m
                            </div>
                            <p className="text-zinc-400 leading-relaxed">
                              {aiRoomResult.scaleCueUsed}. {aiRoomResult.summary}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="mt-6 space-y-5">
                    {activeFilter.params.map((spec) => {
                      const value = activeParams[spec.key];
                      return (
                        <div key={spec.key}>
                          <div className="flex items-center justify-between text-xs mb-1.5">
                            <label
                              htmlFor={`slider-${spec.key}`}
                              className="font-medium text-zinc-200"
                            >
                              {spec.label}
                            </label>
                            <span className="font-mono text-[#F2B705]">
                              {spec.formatValue(value)}
                            </span>
                          </div>
                          <input
                            id={`slider-${spec.key}`}
                            type="range"
                            min={spec.min}
                            max={spec.max}
                            step={spec.step}
                            value={value}
                            onChange={(e) => updateParam(spec.key, parseFloat(e.target.value))}
                            className="optical-slider w-full"
                          />
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-6 pt-4 border-t border-white/10 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={resetActiveParams}
                      className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/10 whitespace-nowrap"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset
                    </button>
                    <button
                      type="button"
                      onClick={randomizeActiveParams}
                      className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/10 whitespace-nowrap"
                    >
                      <Shuffle className="h-3.5 w-3.5" />
                      Randomize
                    </button>
                    {activeFilter.id === 'bio-turing' && (
                      <button
                        type="button"
                        onClick={() => setReseedTrigger((n) => n + 1)}
                        className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20 whitespace-nowrap"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Reseed Bio-Turing Culture
                      </button>
                    )}
                  </div>
                </div>

                {/* Tactile Shutter & Quick Archive Deck */}
                <div className="rounded-xl border border-white/10 bg-[#0B0B0E] p-5">
                  <div className="flex items-center justify-between gap-3 mb-4">
                    <span className="text-xs font-medium text-zinc-300">Shutter Release</span>
                    <div className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#121216] p-1">
                      <Timer className="ml-1.5 h-3.5 w-3.5 text-zinc-400" />
                      {([0, 3, 5] as const).map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => setTimerSeconds(sec)}
                          className={`min-h-[30px] rounded px-2 py-0.5 text-xs font-mono transition-colors ${
                            timerSeconds === sec
                              ? 'bg-white/15 text-white'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {sec === 0 ? 'Off' : `${sec}s`}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleShutterClick}
                    className="group flex min-h-[54px] w-full items-center justify-center gap-3 rounded-xl bg-[#F2B705] px-5 py-3 text-sm font-semibold text-[#050505] transition-transform active:scale-[0.98] hover:bg-[#f5c42e]"
                  >
                    <span className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-[#050505]">
                      <span className="h-2 w-2 rounded-full bg-[#050505]" />
                    </span>
                    {countdownValue !== null
                      ? `Cancel Timer (${countdownValue}s)`
                      : 'Capture Frame'}
                  </button>

                  <p className="mt-2.5 text-center text-[11px] text-zinc-500">
                    Press Spacebar anytime to capture full-resolution PNG
                  </p>

                  {/* Latest Capture Preview */}
                  {shots.length > 0 && (
                    <div className="mt-5 pt-4 border-t border-white/10 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setActiveTab('gallery')}
                        className="flex items-center gap-3 text-left min-w-0 group"
                      >
                        <img
                          src={shots[0].dataUrl}
                          alt="Most recent capture"
                          referrerPolicy="no-referrer"
                          className="h-12 w-16 rounded-md border border-white/15 object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-white group-hover:text-[#F2B705] transition-colors">
                            {shots[0].filterName}
                          </p>
                          <p className="text-[11px] text-zinc-400 font-mono">
                            View all {shots.length} frames
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveTab('atlas')}
                        aria-label="Open Filter Atlas"
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-300 hover:bg-white/10 hover:text-white shrink-0"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-[#F2B705]" />
                        Atlas
                      </button>
                    </div>
                  )}
                </div>
              </aside>
            </div>
          </div>
        )}

        {activeTab === 'plugins' && (
          <PluginStudio
            customPlugins={customPlugins}
            onInstallPlugin={handleInstallPlugin}
            onDeletePlugin={handleDeletePlugin}
            onOpenInViewfinder={(id) => {
              setActiveFilterId(id);
              setActiveTab('viewfinder');
            }}
          />
        )}

        {activeTab === 'gallery' && (
          <ContactSheet
            shots={shots}
            onDelete={handleDeleteShot}
            onLoadRecipe={handleLoadRecipe}
            onGoToViewfinder={() => setActiveTab('viewfinder')}
          />
        )}

        {activeTab === 'atlas' && (
          <FilterAtlas
            activeFilterId={activeFilter.id}
            onSelectFilter={(id) => {
              setActiveFilterId(id);
              setActiveTab('viewfinder');
            }}
          />
        )}
      </main>
    </div>
  );
}
