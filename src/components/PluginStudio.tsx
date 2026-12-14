import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Code2,
  Copy,
  Download,
  FileCode2,
  Play,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  EXAMPLE_PLUGIN_MANIFEST,
  generateAiSdkSpecDocument,
  KromaPluginManifest,
  parsePluginInput,
} from '../optics/plugins';
import { WebGLOpticsEngine } from '../optics/WebGLOpticsEngine';

interface PluginStudioProps {
  customPlugins: KromaPluginManifest[];
  onInstallPlugin: (plugin: KromaPluginManifest) => void;
  onDeletePlugin: (id: string) => void;
  onOpenInViewfinder: (filterId: string) => void;
}

export const PluginStudio: React.FC<PluginStudioProps> = ({
  customPlugins,
  onInstallPlugin,
  onDeletePlugin,
  onOpenInViewfinder,
}) => {
  const [userIdea, setUserIdea] = useState<string>('');
  const [copiedPrompt, setCopiedPrompt] = useState<boolean>(false);
  const [codeInput, setCodeInput] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const generatedSpec = useMemo(() => generateAiSdkSpecDocument(userIdea), [userIdea]);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(generatedSpec);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Clipboard access was blocked. Use "Download Spec File" instead.',
      });
    }
  };

  const downloadTextFile = (filename: string, content: string, mime = 'text/plain') => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadSpec = () => {
    downloadTextFile('kroma-filter-sdk.md', generatedSpec, 'text/markdown');
  };

  const handleDownloadStarterTemplate = () => {
    downloadTextFile(
      'example-filter.kroma.json',
      JSON.stringify(EXAMPLE_PLUGIN_MANIFEST, null, 2),
      'application/json'
    );
  };

  const handleExportPlugin = (plugin: KromaPluginManifest) => {
    const slug = plugin.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'filter';
    downloadTextFile(`${slug}.kroma.json`, JSON.stringify(plugin, null, 2), 'application/json');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCodeInput(reader.result);
        setStatusMessage(null);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCompileAndInstall = () => {
    const parsed = parsePluginInput(codeInput);
    if (!parsed.manifest) {
      setStatusMessage({
        type: 'error',
        text: parsed.error || 'Could not parse plugin input.',
      });
      return;
    }

    const validation = WebGLOpticsEngine.validateShaderSource(parsed.manifest.fragmentShader);
    if (!validation.ok) {
      setStatusMessage({
        type: 'error',
        text: `WebGL Compiler Error: ${validation.error}`,
      });
      return;
    }

    onInstallPlugin(parsed.manifest);
    setStatusMessage({
      type: 'success',
      text: `Installed "${parsed.manifest.name}". Compiled cleanly on GPU and added to your Viewfinder.`,
    });
  };

  return (
    <section className="mx-auto max-w-[1440px] px-4 sm:px-6 py-6">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.glsl,.frag,.txt,application/json,text/plain"
        onChange={handleFileUpload}
        className="hidden"
      />

      <div className="max-w-3xl pb-6 border-b border-white/10">
        <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white [text-wrap:balance]">
          Filter Plugin Studio
        </h2>
        <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
          Export the Kroma Optics specification prompt or SDK file to any external AI, ask it to
          invent or build a custom filter, then paste the returned JSON or GLSL code here to
          compile and run it live in your camera.
        </p>
      </div>

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Left Column: Export Prompt & SDK Specification */}
        <div className="rounded-xl border border-white/10 bg-[#0B0B0E] p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-lg font-semibold text-white">
                01. Export AI Prompt & Spec File
              </h3>
              <p className="mt-1 text-xs text-zinc-400">
                Send this prompt or file to another AI with your filter idea.
              </p>
            </div>
            <FileCode2 className="h-5 w-5 text-[#F2B705] shrink-0" />
          </div>

          <div>
            <label htmlFor="plugin-idea" className="block text-xs font-medium text-zinc-300 mb-1.5">
              Filter Idea (optional — leave blank so the AI invents one)
            </label>
            <input
              id="plugin-idea"
              type="text"
              value={userIdea}
              onChange={(e) => setUserIdea(e.target.value)}
              placeholder="e.g., Liquid mercury mirror waves or X-ray thermal edge bloom"
              className="w-full min-h-[42px] rounded-lg border border-white/15 bg-[#121216] px-3.5 py-2 text-sm text-white placeholder:text-zinc-500 focus:border-[#F2B705] focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs text-zinc-400 mb-1.5">
              <span>Generated SDK Prompt Preview</span>
              <span className="font-mono">{generatedSpec.length} chars</span>
            </div>
            <pre className="h-64 overflow-y-auto rounded-lg border border-white/10 bg-[#070709] p-3.5 text-[11px] font-mono text-zinc-300 whitespace-pre-wrap leading-relaxed">
              {generatedSpec}
            </pre>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleCopyPrompt}
              className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#F2B705] px-4 py-2 text-xs font-semibold text-[#050505] hover:bg-[#f5c42e] whitespace-nowrap"
            >
              {copiedPrompt ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copiedPrompt ? 'Copied Prompt' : 'Copy AI Prompt'}
            </button>
            <button
              type="button"
              onClick={handleDownloadSpec}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Export Spec (.md)
            </button>
            <button
              type="button"
              onClick={handleDownloadStarterTemplate}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Template (.json)
            </button>
          </div>
        </div>

        {/* Right Column: Import Code / File & Live GPU Compiler */}
        <div className="rounded-xl border border-white/10 bg-[#0B0B0E] p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-lg font-semibold text-white">
                02. Import Code or File
              </h3>
              <p className="mt-1 text-xs text-zinc-400">
                Paste the JSON or GLSL shader returned by the AI, or import a file.
              </p>
            </div>
            <Code2 className="h-5 w-5 text-[#F2B705] shrink-0" />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              Import .json / .glsl File
            </button>
            <button
              type="button"
              onClick={() => {
                setCodeInput(JSON.stringify(EXAMPLE_PLUGIN_MANIFEST, null, 2));
                setStatusMessage(null);
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/10 whitespace-nowrap"
            >
              Load Example (Schlieren)
            </button>
          </div>

          <textarea
            value={codeInput}
            onChange={(e) => {
              setCodeInput(e.target.value);
              if (statusMessage) setStatusMessage(null);
            }}
            spellCheck={false}
            placeholder={`Paste AI-generated JSON manifest or raw GLSL void main() { ... } here...`}
            className="h-64 w-full rounded-lg border border-white/15 bg-[#070709] p-3.5 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:border-[#F2B705] focus:outline-none resize-y"
          />

          {statusMessage && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed ${
                statusMessage.type === 'error'
                  ? 'border-red-500/40 bg-red-500/10 text-red-200'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              }`}
            >
              {statusMessage.text}
            </div>
          )}

          <button
            type="button"
            onClick={handleCompileAndInstall}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#F2B705] px-5 py-2.5 text-sm font-semibold text-[#050505] transition-transform active:scale-[0.99] hover:bg-[#f5c42e]"
          >
            <Play className="h-4 w-4" />
            Compile & Install Filter
          </button>
        </div>
      </div>

      {/* Installed Custom Plugins Library */}
      <div className="mt-8 pt-6 border-t border-white/10">
        <div className="flex items-baseline justify-between gap-4 mb-4">
          <h3 className="font-display text-xl font-semibold text-white">
            Installed Custom Filters ({customPlugins.length})
          </h3>
          <span className="text-xs text-zinc-500">Saved locally in browser</span>
        </div>

        {customPlugins.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-[#0B0B0E] p-6 text-center text-sm text-zinc-400">
            No custom plugins installed yet. Copy the AI prompt above or click "Load Example
            (Schlieren)" to test compiling your first custom shader filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {customPlugins.map((plugin) => (
              <article
                key={plugin.id}
                className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#0B0B0E] p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                    <span>{plugin.category}</span>
                    <span className="font-mono text-zinc-500 truncate">{plugin.formulaLabel}</span>
                  </div>
                  <h4 className="mt-2 font-display text-lg font-semibold text-white">
                    {plugin.name}
                  </h4>
                  <p className="mt-1.5 text-xs text-zinc-400 leading-relaxed">{plugin.shortNote}</p>

                  <div className="mt-4 pt-3 border-t border-white/10 flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-mono text-zinc-400">
                    {plugin.params.map((p) => (
                      <span key={p.key}>{p.label}</span>
                    ))}
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenInViewfinder(plugin.id)}
                    className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-[#F2B705] hover:text-[#050505] whitespace-nowrap"
                  >
                    Open in Viewfinder
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Edit plugin code"
                    onClick={() => {
                      setCodeInput(JSON.stringify(plugin, null, 2));
                      setStatusMessage(null);
                    }}
                    className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-white/10 text-zinc-300 hover:bg-white/10 hover:text-white"
                  >
                    <Code2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Export plugin JSON"
                    onClick={() => handleExportPlugin(plugin)}
                    className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-white/10 text-zinc-300 hover:bg-white/10 hover:text-white"
                  >
                    <Download className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Delete plugin"
                    onClick={() => onDeletePlugin(plugin.id)}
                    className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-white/10 text-zinc-400 hover:bg-red-500/15 hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
