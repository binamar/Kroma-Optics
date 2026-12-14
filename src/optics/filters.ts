export interface FilterParamSpec {
  key: 'p1' | 'p2' | 'p3';
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  formatValue: (val: number) => string;
}

export interface OpticalFilterSpec {
  id: string;
  name: string;
  category: 'Temporal' | 'Physical' | 'Biological' | 'Spectral' | 'Spatial';
  shortNote: string;
  principle: string;
  formulaLabel: string;
  accentHex: string;
  params: [FilterParamSpec, FilterParamSpec, FilterParamSpec];
}

export type FilterParamValues = {
  p1: number;
  p2: number;
  p3: number;
};

export const OPTICAL_FILTERS: OpticalFilterSpec[] = [
  {
    id: 'spatial-room',
    name: 'Smart Room Area',
    category: 'Spatial',
    shortNote: 'AI + perspective homography room area metrology',
    principle:
      'Combines real-time architectural edge-tensor detection with planar perspective homography and Gemini Vision scale inference to measure room floor or wall area (m² / ft²) directly through the lens.',
    formulaLabel: 'A = W² · ‖K⁻¹h₂‖ / ‖K⁻¹h₁‖',
    accentHex: '#F2B705',
    params: [
      {
        key: 'p1',
        label: 'Plane Sensitivity',
        unit: '',
        min: 0.1,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.62,
        formatValue: (v) => `${(v * 100).toFixed(0)}%`,
      },
      {
        key: 'p2',
        label: 'Edge Laser Gain',
        unit: '',
        min: 0.0,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.72,
        formatValue: (v) => `${(v * 100).toFixed(0)}%`,
      },
      {
        key: 'p3',
        label: 'Scan Sweep',
        unit: 'Hz',
        min: 0.0,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.45,
        formatValue: (v) => `${(0.2 + v * 1.8).toFixed(1)} Hz`,
      },
    ],
  },
  {
    id: 'slit-scan',
    name: 'Temporal Slit-Scan',
    category: 'Temporal',
    shortNote: 'Slices a 16-frame time buffer across space',
    principle:
      'Instead of exposing the whole sensor at one instant, each spatial band samples a distinct slice from a rolling 16-frame temporal memory buffer, bending motion into fluid sculptures.',
    formulaLabel: 'I(x,y) = B(x, y, τ(x,y))',
    accentHex: '#F2B705',
    params: [
      {
        key: 'p1',
        label: 'Time Skew',
        unit: 'fr',
        min: 0.1,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.85,
        formatValue: (v) => `${Math.round(v * 16)} fr`,
      },
      {
        key: 'p2',
        label: 'Scan Geometry',
        unit: 'mode',
        min: 0,
        max: 1,
        step: 0.01,
        defaultValue: 0.35,
        formatValue: (v) => (v < 0.33 ? 'Horizon' : v < 0.66 ? 'Radial' : 'Vortex'),
      },
      {
        key: 'p3',
        label: 'Phase Drift',
        unit: 'rad',
        min: 0,
        max: 1,
        step: 0.01,
        defaultValue: 0.25,
        formatValue: (v) => `${(v * 6.28).toFixed(2)} rad`,
      },
    ],
  },
  {
    id: 'bio-turing',
    name: 'Bio-Turing Morph',
    category: 'Biological',
    shortNote: 'Live Gray-Scott reaction-diffusion over edges',
    principle:
      'Couples a real-time two-chemical Laplacian reaction-diffusion solver directly to live camera luminance gradients, causing organic coral and zebra Turing patterns to grow along silhouettes.',
    formulaLabel: '∂v/∂t = D∇²v + uv² − (F+k)v',
    accentHex: '#34D399',
    params: [
      {
        key: 'p1',
        label: 'Feed Coupling',
        unit: '',
        min: 0.1,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.65,
        formatValue: (v) => `${(0.02 + v * 0.05).toFixed(3)}`,
      },
      {
        key: 'p2',
        label: 'Morph Contrast',
        unit: 'x',
        min: 0.1,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.72,
        formatValue: (v) => `${(v * 100).toFixed(0)}%`,
      },
      {
        key: 'p3',
        label: 'Pigment Blend',
        unit: '',
        min: 0,
        max: 1,
        step: 0.01,
        defaultValue: 0.55,
        formatValue: (v) => `${(v * 100).toFixed(0)}%`,
      },
    ],
  },
  {
    id: 'thin-film',
    name: 'Thin-Film Interference',
    category: 'Spectral',
    shortNote: 'Nanometer soap-bubble & bismuth wave spectra',
    principle:
      'Translates local spatial gradients and motion velocity into nanometer optical film thickness, computing constructive and destructive wavelength interference across 460–650 nm.',
    formulaLabel: 'Δ = 2·n·d·cos(θ) + λ/2',
    accentHex: '#60A5FA',
    params: [
      {
        key: 'p1',
        label: 'Film Thickness',
        unit: 'nm',
        min: 0.1,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.52,
        formatValue: (v) => `${Math.round(180 + v * 620)} nm`,
      },
      {
        key: 'p2',
        label: 'Motion Sensitivity',
        unit: '',
        min: 0,
        max: 1,
        step: 0.01,
        defaultValue: 0.68,
        formatValue: (v) => `${(v * 100).toFixed(0)}%`,
      },
      {
        key: 'p3',
        label: 'Spectral Purity',
        unit: '',
        min: 0.1,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.78,
        formatValue: (v) => `${(v * 100).toFixed(0)}%`,
      },
    ],
  },
  {
    id: 'vector-flow',
    name: 'Curl Vector Field',
    category: 'Physical',
    shortNote: 'Real-time contour streamlines via edge tangents',
    principle:
      'Extracts the orthogonal tangent vector of the Sobel luminance tensor at every pixel and advects crisp procedural streamlines along natural contours in real time.',
    formulaLabel: 'T(x,y) = [−∂L/∂y, ∂L/∂x]',
    accentHex: '#F2B705',
    params: [
      {
        key: 'p1',
        label: 'Line Density',
        unit: 'lpi',
        min: 0.1,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.58,
        formatValue: (v) => `${Math.round(24 + v * 96)} lpi`,
      },
      {
        key: 'p2',
        label: 'Advection Reach',
        unit: 'px',
        min: 0.1,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.7,
        formatValue: (v) => `${Math.round(4 + v * 22)} px`,
      },
      {
        key: 'p3',
        label: 'Chroma Ink',
        unit: '',
        min: 0,
        max: 1,
        step: 0.01,
        defaultValue: 0.45,
        formatValue: (v) => `${(v * 100).toFixed(0)}%`,
      },
    ],
  },
  {
    id: 'phase-hologram',
    name: 'Phase Hologram',
    category: 'Spectral',
    shortNote: 'Coherent laser reference-beam interference fringes',
    principle:
      'Mixes local spatial frequency phase with an oblique coherent carrier wave, recreating the optical fringe interference patterns of an analog silver-halide hologram plate.',
    formulaLabel: 'H = |R + O·e^(iφ)|²',
    accentHex: '#A78BFA',
    params: [
      {
        key: 'p1',
        label: 'Carrier Pitch',
        unit: 'Hz',
        min: 0.1,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.48,
        formatValue: (v) => `${Math.round(20 + v * 110)} Hz`,
      },
      {
        key: 'p2',
        label: 'Phase Depth',
        unit: 'π',
        min: 0.1,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.65,
        formatValue: (v) => `${(0.5 + v * 3.5).toFixed(1)}π`,
      },
      {
        key: 'p3',
        label: 'Plate Tint',
        unit: '',
        min: 0,
        max: 1,
        step: 0.01,
        defaultValue: 0.5,
        formatValue: (v) => (v < 0.35 ? 'Silver' : v < 0.7 ? 'Cobalt' : 'Dichroic'),
      },
    ],
  },
  {
    id: 'caustic-lens',
    name: 'Chromatic Caustics',
    category: 'Physical',
    shortNote: 'Snell’s law dispersion through molten glass',
    principle:
      'Models uneven molten optical glass whose surface normals bend Red, Green, and Blue rays at distinct Abbe refractive indices, concentrating luminous caustic arcs.',
    formulaLabel: 'n₁·sin(θ₁) = n₂(λ)·sin(θ₂)',
    accentHex: '#38BDF8',
    params: [
      {
        key: 'p1',
        label: 'Glass Curvature',
        unit: 'D',
        min: 0.05,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.55,
        formatValue: (v) => `${(v * 12).toFixed(1)} D`,
      },
      {
        key: 'p2',
        label: 'Abbe Dispersion',
        unit: 'Vd',
        min: 0,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.72,
        formatValue: (v) => `${Math.round(80 - v * 62)} Vd`,
      },
      {
        key: 'p3',
        label: 'Caustic Focus',
        unit: '',
        min: 0,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.62,
        formatValue: (v) => `${(v * 100).toFixed(0)}%`,
      },
    ],
  },
  {
    id: 'planck-contour',
    name: 'Planck Iso-Contours',
    category: 'Spectral',
    shortNote: 'Blackbody radiation bands with topographic lines',
    principle:
      'Projects scene radiometric intensity onto a physical Planck blackbody curve while slicing crisp anti-aliased iso-luminance elevation contours across tonal plateaus.',
    formulaLabel: 'B(λ,T) = 2hc²/λ⁵ · (e^(hc/λkT) − 1)⁻¹',
    accentHex: '#FB7185',
    params: [
      {
        key: 'p1',
        label: 'Contour Steps',
        unit: 'lvl',
        min: 0.1,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.45,
        formatValue: (v) => `${Math.round(5 + v * 20)} lvl`,
      },
      {
        key: 'p2',
        label: 'Kelvin Bias',
        unit: 'K',
        min: 0,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.52,
        formatValue: (v) => `${Math.round(1800 + v * 6200)} K`,
      },
      {
        key: 'p3',
        label: 'Line Precision',
        unit: 'px',
        min: 0.1,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.65,
        formatValue: (v) => `${(0.5 + v * 1.5).toFixed(1)} px`,
      },
    ],
  },
  {
    id: 'entropy-sort',
    name: 'Entropy Pixel-Sort',
    category: 'Temporal',
    shortNote: 'Directional thresholded luminance-streak sorting',
    principle:
      'Evaluates local luminance gates along an arbitrary directional vector, displacing bright highlights into clean architectural data-ribbons while anchoring deep shadows.',
    formulaLabel: 'S(p) = sort_k { L(p + k·d̂) > θ }',
    accentHex: '#FBBF24',
    params: [
      {
        key: 'p1',
        label: 'Luminance Gate',
        unit: 'EV',
        min: 0.05,
        max: 0.95,
        step: 0.01,
        defaultValue: 0.48,
        formatValue: (v) => `${((v - 0.5) * 4).toFixed(1)} EV`,
      },
      {
        key: 'p2',
        label: 'Streak Span',
        unit: 'px',
        min: 0.1,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.68,
        formatValue: (v) => `${Math.round(16 + v * 160)} px`,
      },
      {
        key: 'p3',
        label: 'Drift Angle',
        unit: 'deg',
        min: 0,
        max: 1.0,
        step: 0.01,
        defaultValue: 0.125,
        formatValue: (v) => `${Math.round(v * 360)}°`,
      },
    ],
  },
];

export function getDefaultParams(filter: OpticalFilterSpec): FilterParamValues {
  return {
    p1: filter.params[0].defaultValue,
    p2: filter.params[1].defaultValue,
    p3: filter.params[2].defaultValue,
  };
}
