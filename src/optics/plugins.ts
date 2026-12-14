import { FilterParamSpec, OpticalFilterSpec } from './filters';

export interface PluginParamInput {
  key: 'p1' | 'p2' | 'p3';
  label: string;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  defaultValue?: number;
}

export interface KromaPluginManifest {
  schemaVersion: 1;
  id: string;
  name: string;
  category: 'Custom' | 'Temporal' | 'Physical' | 'Biological' | 'Spectral' | 'Spatial';
  shortNote: string;
  principle: string;
  formulaLabel?: string;
  params: [PluginParamInput, PluginParamInput, PluginParamInput];
  fragmentShader: string;
  createdAt: number;
}

const STORAGE_KEY = 'kroma_optics_custom_plugins_v1';

export function slugifyPluginId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return `custom-${base || 'shader'}-${Math.random().toString(36).slice(2, 6)}`;
}

export function hydratePluginToFilterSpec(plugin: KromaPluginManifest): OpticalFilterSpec {
  const mapParam = (
    p: PluginParamInput | undefined,
    fallbackKey: 'p1' | 'p2' | 'p3',
    idx: number
  ): FilterParamSpec => {
    const min = typeof p?.min === 'number' && Number.isFinite(p.min) ? p.min : 0;
    const max = typeof p?.max === 'number' && Number.isFinite(p.max) && p.max > min ? p.max : 1;
    const step = typeof p?.step === 'number' && p.step > 0 ? p.step : 0.01;
    const rawDef = typeof p?.defaultValue === 'number' ? p.defaultValue : (min + max) * 0.5;
    const defaultValue = Math.min(max, Math.max(min, rawDef));
    const unit = (p?.unit ?? '').trim();

    return {
      key: fallbackKey,
      label: (p?.label ?? `Parameter ${idx + 1}`).trim() || `Parameter ${idx + 1}`,
      unit,
      min,
      max,
      step,
      defaultValue,
      formatValue: (v: number) => {
        const formatted = Math.abs(max - min) <= 2 ? v.toFixed(2) : v.toFixed(1);
        return unit ? `${formatted} ${unit}` : formatted;
      },
    };
  };

  const validCategory = ['Temporal', 'Physical', 'Biological', 'Spectral', 'Spatial'].includes(
    plugin.category
  )
    ? (plugin.category as OpticalFilterSpec['category'])
    : 'Physical';

  return {
    id: plugin.id,
    name: plugin.name,
    category: validCategory,
    shortNote: plugin.shortNote || 'Imported custom GLSL shader plugin',
    principle:
      plugin.principle ||
      'Custom real-time WebGL fragment shader compiled directly onto the GPU pipeline.',
    formulaLabel: plugin.formulaLabel || 'Custom GLSL ES 1.00',
    accentHex: '#F2B705',
    params: [
      mapParam(plugin.params?.[0], 'p1', 0),
      mapParam(plugin.params?.[1], 'p2', 1),
      mapParam(plugin.params?.[2], 'p3', 2),
    ],
  };
}

export function loadCustomPlugins(): KromaPluginManifest[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is KromaPluginManifest =>
        Boolean(item && typeof item.id === 'string' && typeof item.fragmentShader === 'string')
    );
  } catch {
    return [];
  }
}

export function saveCustomPlugins(plugins: KromaPluginManifest[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(plugins));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

/**
 * Parses either a Kroma JSON plugin manifest (even if wrapped in ```json fences)
 * or raw GLSL code into a normalized KromaPluginManifest.
 */
export function parsePluginInput(rawInput: string): {
  manifest?: KromaPluginManifest;
  error?: string;
} {
  let cleaned = rawInput.trim();
  if (!cleaned) {
    return { error: 'Paste a plugin JSON manifest or GLSL fragment shader code first.' };
  }

  // Strip markdown code fences if user pasted directly from an AI chat response
  const fenceMatch = cleaned.match(/```(?:json|glsl|c|cpp)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  }

  // Try JSON manifest first
  if (cleaned.startsWith('{')) {
    try {
      const obj = JSON.parse(cleaned) as Partial<KromaPluginManifest>;
      if (!obj.fragmentShader || typeof obj.fragmentShader !== 'string') {
        return { error: 'JSON manifest is missing a "fragmentShader" GLSL string.' };
      }
      const name = (obj.name || 'Untitled Optical Filter').trim();
      const id =
        obj.id && typeof obj.id === 'string' && obj.id.startsWith('custom-')
          ? obj.id
          : slugifyPluginId(name);

      const defaultParams: [PluginParamInput, PluginParamInput, PluginParamInput] = [
        obj.params?.[0] ?? { key: 'p1', label: 'Intensity', unit: '', min: 0, max: 1, step: 0.01, defaultValue: 0.5 },
        obj.params?.[1] ?? { key: 'p2', label: 'Scale', unit: '', min: 0, max: 1, step: 0.01, defaultValue: 0.5 },
        obj.params?.[2] ?? { key: 'p3', label: 'Modulation', unit: '', min: 0, max: 1, step: 0.01, defaultValue: 0.5 },
      ];

      return {
        manifest: {
          schemaVersion: 1,
          id,
          name,
          category: obj.category ?? 'Custom',
          shortNote: (obj.shortNote || 'Custom AI-generated GLSL optical filter').trim(),
          principle: (
            obj.principle ||
            'Imported custom GPU fragment shader running in real time on Kroma Optics.'
          ).trim(),
          formulaLabel: (obj.formulaLabel || 'GLSL ES 1.00').trim(),
          params: defaultParams,
          fragmentShader: obj.fragmentShader.trim(),
          createdAt: Date.now(),
        },
      };
    } catch (err) {
      return {
        error: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Unable to parse JSON.'}`,
      };
    }
  }

  // Fallback: raw GLSL fragment shader pasted directly
  if (cleaned.includes('void main')) {
    const name = 'Custom GLSL Shader';
    return {
      manifest: {
        schemaVersion: 1,
        id: slugifyPluginId(name),
        name,
        category: 'Custom',
        shortNote: 'Direct GLSL fragment shader import',
        principle: 'Raw GLSL ES 1.00 shader compiled directly into the live viewfinder pipeline.',
        formulaLabel: 'GLSL ES 1.00',
        params: [
          { key: 'p1', label: 'Param 1 (u_p1)', unit: '', min: 0, max: 1, step: 0.01, defaultValue: 0.5 },
          { key: 'p2', label: 'Param 2 (u_p2)', unit: '', min: 0, max: 1, step: 0.01, defaultValue: 0.5 },
          { key: 'p3', label: 'Param 3 (u_p3)', unit: '', min: 0, max: 1, step: 0.01, defaultValue: 0.5 },
        ],
        fragmentShader: cleaned,
        createdAt: Date.now(),
      },
    };
  }

  return {
    error: 'Unrecognized format. Paste either a Kroma JSON plugin manifest or GLSL containing void main().',
  };
}

export function generateAiSdkSpecDocument(userIdea?: string): string {
  const ideaSection = userIdea?.trim()
    ? `USER REQUESTED FILTER IDEA:\n"${userIdea.trim()}"\nBuild this exact visual and mathematical concept.`
    : `NO SPECIFIC IDEA PROVIDED:\nInvent a completely original, realistic, experimental computational-photography or optical-physics camera filter that does NOT exist on mainstream social media apps (avoid basic color LUTs, sepia, or simple vignette).`;

  return `# Kroma Optics — Custom GLSL Filter Plugin SDK Specification (v1)

You are creating a real-time camera filter plugin for **Kroma Optics**.
${ideaSection}

## Output Requirements
Return **ONLY** a single valid JSON object (wrapped in \`\`\`json ... \`\`\`) matching this exact schema:

\`\`\`json
{
  "schemaVersion": 1,
  "name": "Short Filter Name (2-4 words)",
  "category": "Physical",
  "shortNote": "One concise sentence describing the effect",
  "principle": "2 sentences explaining the optical or mathematical mechanism",
  "formulaLabel": "Short math equation or physical law",
  "params": [
    { "key": "p1", "label": "Control 1 Name", "unit": "%", "min": 0.0, "max": 1.0, "step": 0.01, "defaultValue": 0.55 },
    { "key": "p2", "label": "Control 2 Name", "unit": "px", "min": 0.0, "max": 1.0, "step": 0.01, "defaultValue": 0.50 },
    { "key": "p3", "label": "Control 3 Name", "unit": "", "min": 0.0, "max": 1.0, "step": 0.01, "defaultValue": 0.45 }
  ],
  "fragmentShader": "void main() { ... }"
}
\`\`\`

Valid values for \`"category"\`: \`"Temporal"\`, \`"Physical"\`, \`"Biological"\`, \`"Spectral"\`, \`"Spatial"\`, or \`"Custom"\`.

## Available GLSL ES 1.00 Environment (Already Injected!)
When writing \`"fragmentShader"\`, write **ONLY** helper functions (if needed) and \`void main() { ... }\`. Do NOT repeat \`precision\`, \`varying v_uv\`, or \`uniform\` declarations unless writing a standalone shader—the host engine automatically prepends all of the following:

- \`varying vec2 v_uv;\` — normalized coordinates from \`(0.0, 0.0)\` bottom-left to \`(1.0, 1.0)\` top-right.
- \`uniform sampler2D u_current;\` — current aspect-corrected camera/video frame.
- \`uniform sampler2D u_atlas;\` — 16-frame rolling temporal memory buffer.
- \`uniform vec2 u_resolution;\` — output canvas pixel dimensions.
- \`uniform vec2 u_texelSize;\` — \`1.0 / sourceResolution\` for crisp neighbor sampling.
- \`uniform float u_time;\` — elapsed seconds for smooth motion.
- \`uniform float u_p1;\`, \`uniform float u_p2;\`, \`uniform float u_p3;\` — live values from the 3 user sliders!
- **Built-in Helper Functions:**
  - \`float luma(vec3 c)\` — perceptual luminance \`0.0..1.0\`.
  - \`vec2 sobelGrad(vec2 uv)\` — 3x3 Sobel luminance gradient vector \`(gx, gy)\`.
  - \`vec4 sampleTemporal(vec2 uv, float ageFrames)\` — samples smoothly from the 16-frame time history (\`ageFrames\` from \`0.0\` newest to \`15.0\` oldest!).
  - \`vec3 applySplit(vec3 filteredColor)\` — MUST wrap your final RGB color so the user's A/B split-screen comparison works: \`gl_FragColor = vec4(applySplit(clamp(outCol, 0.0, 1.0)), 1.0);\`

## Strict WebGL1 / GLSL ES 1.00 Compatibility Rules
1. Use \`texture2D(u_current, uv)\` — NEVER \`texture()\`.
2. Use explicit floats everywhere (\`1.0\`, \`0.0\`, \`2.0\`, never \`1\` or \`0\` in float expressions).
3. All \`for\` loops MUST use constant integer bounds (e.g., \`for (int i = 0; i < 12; i++)\`).
4. Do NOT use \`fwidth\`, \`dFdx\`, \`dFdy\`, bitwise operators, or \`switch\`.
5. Make sure \`u_p1\`, \`u_p2\`, and \`u_p3\` all visibly and smoothly control the effect!
6. Escape newlines properly inside the JSON \`"fragmentShader"\` string (e.g., \`\\n\`) so \`JSON.parse\` succeeds cleanly.`;
}

export const EXAMPLE_PLUGIN_MANIFEST: KromaPluginManifest = {
  schemaVersion: 1,
  id: 'custom-schlieren-airglow',
  name: 'Schlieren Airglow',
  category: 'Physical',
  shortNote: 'Visualizes simulated heat-plume refraction & acoustic density waves',
  principle:
    'Inspired by Schlieren optical photography used in aerodynamics, this shader computes directional second-order spatial derivatives and temporal air-density ripples to make invisible heat and edge pressure waves visible.',
  formulaLabel: 'I = I₀ + k·(∂²n/∂x²)',
  params: [
    { key: 'p1', label: 'Knife-Edge Gain', unit: 'x', min: 0.1, max: 1.0, step: 0.01, defaultValue: 0.68 },
    { key: 'p2', label: 'Wave Angle', unit: 'rad', min: 0.0, max: 1.0, step: 0.01, defaultValue: 0.35 },
    { key: 'p3', label: 'Thermal Drift', unit: 'Hz', min: 0.0, max: 1.0, step: 0.01, defaultValue: 0.45 },
  ],
  fragmentShader: `void main() {
  vec3 live = texture2D(u_current, v_uv).rgb;
  vec3 past = sampleTemporal(v_uv, 2.5).rgb;
  float angle = u_p2 * 6.28318;
  vec2 knife = vec2(cos(angle), sin(angle));

  vec2 grad = sobelGrad(v_uv);
  float schlieren = dot(grad, knife) * (2.5 + u_p1 * 6.5);

  // Subtle upward thermal convection distortion coupled to edges
  float plume = sin(v_uv.x * 26.0 + u_time * (1.0 + u_p3 * 3.0) + luma(live) * 5.0);
  float motion = length(live - past);
  float density = schlieren + plume * (0.08 + motion * 1.4) * u_p1;

  vec3 warmAir = vec3(1.0, 0.78, 0.25) * max(density, 0.0);
  vec3 coolAir = vec3(0.22, 0.65, 1.0) * max(-density, 0.0);
  vec3 outCol = live * 0.35 + warmAir + coolAir;

  gl_FragColor = vec4(applySplit(clamp(outCol, 0.0, 1.0)), 1.0);
}`,
  createdAt: Date.now(),
};
