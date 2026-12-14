import React, { useEffect, useState } from 'react';
import { Download, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { FilterParamValues, OPTICAL_FILTERS } from '../optics/filters';
import { CapturedShot } from '../optics/storage';

interface ContactSheetProps {
  shots: CapturedShot[];
  onDelete: (id: string) => void;
  onLoadRecipe: (filterId: string, params: FilterParamValues) => void;
  onGoToViewfinder: () => void;
}

export const ContactSheet: React.FC<ContactSheetProps> = ({
  shots,
  onDelete,
  onLoadRecipe,
  onGoToViewfinder,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedShot = shots.find((s) => s.id === selectedId) ?? null;

  useEffect(() => {
    if (!selectedShot) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedShot]);

  const handleDownload = (shot: CapturedShot) => {
    const link = document.createElement('a');
    const slug = shot.filterId;
    link.href = shot.dataUrl;
    link.download = `kroma-${slug}-${shot.createdAt}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (shots.length === 0) {
    return (
      <div className="mx-auto max-w-3xl py-20 text-center">
        <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
          Contact Sheet Empty
        </h2>
        <p className="mt-3 text-sm text-zinc-400 leading-relaxed max-w-md mx-auto">
          Frames captured from the live viewfinder are archived here at full resolution along with
          their exact shader parameters.
        </p>
        <button
          type="button"
          onClick={onGoToViewfinder}
          className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#F2B705] px-5 py-2.5 text-sm font-semibold text-[#050505] transition-transform active:scale-[0.98] hover:bg-[#f5c42e]"
        >
          Open Viewfinder
        </button>
      </div>
    );
  }

  return (
    <section className="mx-auto max-w-[1440px] px-4 sm:px-6 py-6">
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
            Contact Sheet
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            {shots.length} {shots.length === 1 ? 'frame' : 'frames'} stored locally in browser archive
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToViewfinder}
          className="min-h-[40px] rounded-lg border border-white/15 px-4 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-white/30 hover:text-white whitespace-nowrap shrink-0"
        >
          Back to Viewfinder
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {shots.map((shot) => {
          const formattedTime = new Date(shot.createdAt).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          });
          return (
            <article key={shot.id} className="group flex flex-col">
              <button
                type="button"
                onClick={() => setSelectedId(shot.id)}
                className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-white/10 bg-[#0D0D10] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2B705]"
              >
                <img
                  src={shot.dataUrl}
                  alt={`${shot.filterName} capture`}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                />
              </button>

              <div className="mt-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-white">{shot.filterName}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-400 font-mono">
                    <span>
                      {shot.width}×{shot.height}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formattedTime}</span>
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label="Download PNG"
                    onClick={() => handleDownload(shot)}
                    className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <Download className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Delete frame"
                    onClick={() => onDelete(shot.id)}
                    className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-red-500/15 hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Fullscreen Lightbox */}
      {selectedShot && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex flex-col bg-black/95 backdrop-blur-md p-4 sm:p-6"
        >
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-white/10">
            <div className="min-w-0">
              <h3 className="font-display text-lg font-semibold text-white truncate">
                {selectedShot.filterName}
              </h3>
              <p className="text-xs text-zinc-400 font-mono">
                {selectedShot.width}×{selectedShot.height} · {selectedShot.sourceLabel} ·{' '}
                {new Date(selectedShot.createdAt).toLocaleString()}
              </p>
            </div>
            <button
              type="button"
              aria-label="Close lightbox"
              onClick={() => setSelectedId(null)}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-white/15 text-zinc-200 hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex-1 min-h-0 py-4 flex items-center justify-center">
            <img
              src={selectedShot.dataUrl}
              alt={`${selectedShot.filterName} full resolution`}
              referrerPolicy="no-referrer"
              className="max-h-full max-w-full rounded-lg border border-white/10 object-contain"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-white/10">
            <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-400 font-mono">
              {(() => {
                const spec = OPTICAL_FILTERS.find((f) => f.id === selectedShot.filterId);
                if (!spec) return null;
                return spec.params.map((p) => (
                  <span key={p.key}>
                    {p.label}:{' '}
                    <span className="text-zinc-200">
                      {p.formatValue(selectedShot.params[p.key])}
                    </span>
                  </span>
                ));
              })()}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  onLoadRecipe(selectedShot.filterId, selectedShot.params);
                  setSelectedId(null);
                  onGoToViewfinder();
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-white/20 px-4 py-2 text-xs font-medium text-white hover:bg-white/10 whitespace-nowrap"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Load Optics Recipe
              </button>
              <button
                type="button"
                onClick={() => handleDownload(selectedShot)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#F2B705] px-4 py-2 text-xs font-semibold text-[#050505] hover:bg-[#f5c42e] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Download PNG
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
