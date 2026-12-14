import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { OPTICAL_FILTERS } from '../optics/filters';

interface FilterAtlasProps {
  activeFilterId: string;
  onSelectFilter: (filterId: string) => void;
}

export const FilterAtlas: React.FC<FilterAtlasProps> = ({ activeFilterId, onSelectFilter }) => {
  return (
    <section className="mx-auto max-w-[1440px] px-4 sm:px-6 py-8">
      <div className="max-w-2xl pb-8 border-b border-white/10">
        <h2 className="font-display text-3xl font-semibold tracking-tight text-white [text-wrap:balance]">
          Computational Optics Beyond Social Media Presets
        </h2>
        <p className="mt-3 text-sm sm:text-base text-zinc-400 leading-relaxed">
          Conventional camera apps apply static color curves or facial meshes. Kroma Optics runs
          eight custom GPU fragment solvers—sampling temporal ring buffers, live reaction-diffusion
          PDEs, and physical wave equations directly on every frame.
        </p>
      </div>

      <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
        {OPTICAL_FILTERS.map((filter, idx) => {
          const isCurrent = filter.id === activeFilterId;
          return (
            <article
              key={filter.id}
              className={`flex flex-col justify-between rounded-xl border p-6 transition-colors ${
                isCurrent
                  ? 'border-[#F2B705]/60 bg-[#121215]'
                  : 'border-white/10 bg-[#0B0B0E] hover:border-white/20'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-4 text-xs text-zinc-400">
                  <span>
                    0{idx + 1}. {filter.category}
                  </span>
                  <span className="font-mono text-zinc-500">{filter.formulaLabel}</span>
                </div>

                <h3 className="mt-3 font-display text-xl font-semibold tracking-tight text-white">
                  {filter.name}
                </h3>

                <p className="mt-2.5 text-sm text-zinc-300 leading-relaxed">{filter.principle}</p>

                <div className="mt-5 pt-4 border-t border-white/10 grid grid-cols-3 gap-3 text-xs">
                  {filter.params.map((p) => (
                    <div key={p.key}>
                      <p className="text-zinc-500 truncate">{p.label}</p>
                      <p className="mt-0.5 font-mono text-zinc-200">
                        {p.formatValue(p.defaultValue)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-6 flex items-center justify-between">
                <span className="text-xs text-zinc-500">
                  {isCurrent ? 'Loaded in Viewfinder' : 'Real-time WebGL solver'}
                </span>
                <button
                  type="button"
                  onClick={() => onSelectFilter(filter.id)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-white/10 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#F2B705] hover:text-[#050505] whitespace-nowrap"
                >
                  Open in Viewfinder
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};
