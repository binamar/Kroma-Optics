export const FULLSCREEN_VERTEX_SHADER = `
attribute vec2 a_position;
varying vec2 v_uv;

void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

/**
 * Copies and aspect-fits (cover) the raw video/image source into a normalized 0..1 FBO texture.
 * Handles horizontal mirroring for front-facing camera mode.
 */
export const PREPROCESS_FRAGMENT_SHADER = `
precision highp float;
varying vec2 v_uv;

uniform sampler2D u_source;
uniform vec2 u_sourceSize;
uniform vec2 u_targetSize;
uniform float u_mirror;
uniform float u_flipY;

void main() {
  vec2 uv = v_uv;
  if (u_flipY > 0.5) {
    uv.y = 1.0 - uv.y;
  }
  if (u_mirror > 0.5) {
    uv.x = 1.0 - uv.x;
  }

  float srcAspect = max(u_sourceSize.x, 1.0) / max(u_sourceSize.y, 1.0);
  float dstAspect = max(u_targetSize.x, 1.0) / max(u_targetSize.y, 1.0);

  vec2 scale = vec2(1.0, 1.0);
  if (srcAspect > dstAspect) {
    scale.x = dstAspect / srcAspect;
  } else {
    scale.y = srcAspect / dstAspect;
  }

  vec2 coveredUv = (uv - 0.5) * scale + 0.5;
  gl_FragColor = texture2D(u_source, clamp(coveredUv, 0.001, 0.999));
}
`;

export const COPY_FRAGMENT_SHADER = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_tex;

void main() {
  gl_FragColor = texture2D(u_tex, v_uv);
}
`;

/**
 * Gray-Scott Reaction-Diffusion step coupled to live camera edges and luminance.
 * Channel R = chemical U, Channel G = chemical V, Channel B = smoothed edge energy.
 */
export const REACTION_DIFFUSION_FRAGMENT_SHADER = `
precision highp float;
varying vec2 v_uv;

uniform sampler2D u_rdPrev;
uniform sampler2D u_current;
uniform vec2 u_texelSize;
uniform float u_feedParam;
uniform float u_time;

float getLuma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

void main() {
  vec2 px = u_texelSize * 1.35;
  vec4 center = texture2D(u_rdPrev, v_uv);
  float u = center.r;
  float v = center.g;

  // 9-point isotropic Laplacian
  vec2 lap = vec2(0.0);
  lap += texture2D(u_rdPrev, v_uv + vec2(-px.x, -px.y)).rg * 0.05;
  lap += texture2D(u_rdPrev, v_uv + vec2(0.0,   -px.y)).rg * 0.20;
  lap += texture2D(u_rdPrev, v_uv + vec2(px.x,  -px.y)).rg * 0.05;
  lap += texture2D(u_rdPrev, v_uv + vec2(-px.x,  0.0)).rg  * 0.20;
  lap += center.rg * -1.0;
  lap += texture2D(u_rdPrev, v_uv + vec2(px.x,   0.0)).rg  * 0.20;
  lap += texture2D(u_rdPrev, v_uv + vec2(-px.x,  px.y)).rg * 0.05;
  lap += texture2D(u_rdPrev, v_uv + vec2(0.0,    px.y)).rg * 0.20;
  lap += texture2D(u_rdPrev, v_uv + vec2(px.x,   px.y)).rg * 0.05;

  // Sample live video edge gradient to continuously seed & modulate reaction
  vec2 cpx = u_texelSize * 2.0;
  float lC = getLuma(texture2D(u_current, v_uv).rgb);
  float lL = getLuma(texture2D(u_current, v_uv - vec2(cpx.x, 0.0)).rgb);
  float lR = getLuma(texture2D(u_current, v_uv + vec2(cpx.x, 0.0)).rgb);
  float lU = getLuma(texture2D(u_current, v_uv - vec2(0.0, cpx.y)).rgb);
  float lD = getLuma(texture2D(u_current, v_uv + vec2(0.0, cpx.y)).rgb);
  float edge = clamp(length(vec2(lR - lL, lD - lU)) * 3.8, 0.0, 1.0);

  // Feed & kill modulated by live scene luminance + edge energy
  float baseF = 0.024 + u_feedParam * 0.036;
  float f = baseF + lC * 0.014 - edge * 0.008;
  float k = 0.056 + (1.0 - lC) * 0.009;

  // Gently inject chemical V along strong silhouettes / edges
  v = clamp(v + edge * 0.065, 0.0, 1.0);

  float uvv = u * v * v;
  float du = 0.2097;
  float dv = 0.105;
  float dt = 1.0;

  float nextU = clamp(u + (du * lap.r - uvv + f * (1.0 - u)) * dt, 0.0, 1.0);
  float nextV = clamp(v + (dv * lap.g + uvv - (f + k) * v) * dt, 0.0, 1.0);

  // Prevent complete stagnation if canvas was uniform
  if (nextV < 0.002 && edge > 0.12) {
    nextV = 0.25;
  }

  gl_FragColor = vec4(nextU, nextV, mix(center.b, edge, 0.25), 1.0);
}
`;

const COMMON_GLSL = `
precision highp float;
varying vec2 v_uv;

uniform sampler2D u_current;
uniform sampler2D u_atlas;
uniform sampler2D u_rd;
uniform vec2 u_resolution;
uniform vec2 u_texelSize;
uniform float u_time;
uniform float u_atlasHead;
uniform float u_p1;
uniform float u_p2;
uniform float u_p3;
uniform float u_split; // 0.0 = full filtered, 0..1 = wipe position (left raw, right filtered)

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

// Samples a frame from the 4x4 temporal ring-buffer atlas.
// age = 0.0 is newest frame, age = 15.0 is oldest frame.
vec4 sampleTemporalSlot(vec2 uv, float slotIdx) {
  float idx = mod(slotIdx, 16.0);
  float col = mod(idx, 4.0);
  float row = floor(idx / 4.0);
  vec2 clamped = clamp(uv, 0.004, 0.996);
  vec2 atlasUv = (vec2(col, row) + clamped) * 0.25;
  return texture2D(u_atlas, atlasUv);
}

vec4 sampleTemporal(vec2 uv, float ageFrames) {
  float a = clamp(ageFrames, 0.0, 15.0);
  float a0 = floor(a);
  float a1 = min(a0 + 1.0, 15.0);
  float frac = a - a0;

  float slot0 = mod(u_atlasHead - a0 + 16.0, 16.0);
  float slot1 = mod(u_atlasHead - a1 + 16.0, 16.0);
  return mix(sampleTemporalSlot(uv, slot0), sampleTemporalSlot(uv, slot1), frac);
}

vec2 sobelGrad(vec2 uv) {
  vec2 e = u_texelSize * 1.5;
  float tl = luma(texture2D(u_current, uv + vec2(-e.x, -e.y)).rgb);
  float t  = luma(texture2D(u_current, uv + vec2( 0.0, -e.y)).rgb);
  float tr = luma(texture2D(u_current, uv + vec2( e.x, -e.y)).rgb);
  float l  = luma(texture2D(u_current, uv + vec2(-e.x,  0.0)).rgb);
  float r  = luma(texture2D(u_current, uv + vec2( e.x,  0.0)).rgb);
  float bl = luma(texture2D(u_current, uv + vec2(-e.x,  e.y)).rgb);
  float b  = luma(texture2D(u_current, uv + vec2( 0.0,  e.y)).rgb);
  float br = luma(texture2D(u_current, uv + vec2( e.x,  e.y)).rgb);

  float gx = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);
  float gy = (bl + 2.0 * b + br) - (tl + 2.0 * t + tr);
  return vec2(gx, gy);
}

vec3 applySplit(vec3 filtered) {
  if (u_split <= 0.001) {
    return filtered;
  }
  vec3 raw = texture2D(u_current, v_uv).rgb;
  if (v_uv.x < u_split) {
    return raw;
  }
  return filtered;
}
`;

const FILTER_BODIES: Record<string, string> = {
  'slit-scan': `
    void main() {
      vec2 centered = v_uv - 0.5;
      float aspect = u_resolution.x / max(u_resolution.y, 1.0);
      vec2 p = vec2(centered.x * aspect, centered.y);

      float scanCoord = 0.0;
      if (u_p2 < 0.33) {
        // Horizontal wave slit-scan
        scanCoord = v_uv.y + sin(v_uv.x * 6.2831 + u_p3 * 6.2831) * 0.14;
      } else if (u_p2 < 0.66) {
        // Concentric radial time ripples
        float r = length(p) * 1.45;
        scanCoord = r + sin(r * 10.0 - u_time * 1.4 + u_p3 * 6.2831) * 0.08;
      } else {
        // Archimedean vortex spiral scan
        float r = length(p);
        float theta = atan(p.y, p.x) / 6.2831 + 0.5;
        scanCoord = fract(theta * 2.0 + r * 1.4 + u_p3);
      }

      float age = clamp(fract(scanCoord + u_p3 * 0.25), 0.0, 1.0) * (u_p1 * 15.0);
      vec3 col = sampleTemporal(v_uv, age).rgb;

      // Subtle chromatic time-shear on rapid motion regions
      vec3 colNext = sampleTemporal(v_uv, min(age + 1.8, 15.0)).rgb;
      float motion = length(col - colNext);
      vec3 outCol = vec3(
        sampleTemporal(v_uv, clamp(age - motion * 3.0, 0.0, 15.0)).r,
        col.g,
        sampleTemporal(v_uv, clamp(age + motion * 3.0, 0.0, 15.0)).b
      );
      outCol = mix(col, outCol, 0.65);

      gl_FragColor = vec4(applySplit(outCol), 1.0);
    }
  `,

  'bio-turing': `
    void main() {
      vec3 live = texture2D(u_current, v_uv).rgb;
      vec4 rd = texture2D(u_rd, v_uv);
      float u = rd.r;
      float v = rd.g;
      float edge = rd.b;

      // Amplify Turing ridge contrast
      float ridge = smoothstep(0.14, 0.44, v);
      float contrast = mix(0.6, 2.2, u_p2);
      float pattern = clamp((v - u * 0.35 + 0.18) * contrast, 0.0, 1.0);

      // Compute Turing micro-normal for tactile relief shading
      vec2 e = u_texelSize * 2.0;
      float vR = texture2D(u_rd, v_uv + vec2(e.x, 0.0)).g;
      float vD = texture2D(u_rd, v_uv + vec2(0.0, e.y)).g;
      vec3 normal = normalize(vec3((v - vR) * 14.0, (v - vD) * 14.0, 1.0));
      float spec = pow(max(dot(normal, normalize(vec3(0.4, 0.6, 0.7))), 0.0), 12.0);

      // Bio-mineral palette modulated by original scene hues
      vec3 darkSubstrate = live * 0.22 + vec3(0.02, 0.04, 0.05);
      vec3 biolum = mix(vec3(0.18, 0.92, 0.66), live * 1.45 + vec3(0.15), u_p3);
      vec3 coral = mix(darkSubstrate, biolum, smoothstep(0.22, 0.78, pattern));
      coral += vec3(0.85, 0.98, 0.92) * spec * 0.32 * ridge;
      coral += live * edge * 0.25;

      gl_FragColor = vec4(applySplit(clamp(coral, 0.0, 1.0)), 1.0);
    }
  `,

  'thin-film': `
    // Physically-inspired thin-film wavelength interference (R=650nm, G=532nm, B=460nm)
    vec3 thinFilmSpectrum(float opticalPathNm) {
      vec3 wavelengths = vec3(650.0, 532.0, 460.0);
      vec3 phase = 4.0 * 3.14159265 * opticalPathNm / wavelengths;
      return 0.5 + 0.5 * cos(phase);
    }

    void main() {
      vec3 live = texture2D(u_current, v_uv).rgb;
      vec3 past = sampleTemporal(v_uv, 3.0).rgb;
      vec2 grad = sobelGrad(v_uv);
      float gradMag = length(grad);
      float motion = length(live - past);

      // Map spatial gradient + temporal velocity + luminance to nanometer film thickness
      float baseNm = 180.0 + u_p1 * 620.0;
      float thickness = baseNm + luma(live) * 320.0 + gradMag * 260.0 + motion * u_p2 * 750.0;
      vec3 interference = thinFilmSpectrum(thickness);

      // Add subtle second-order soap swirl
      float swirl = sin(v_uv.x * 7.0 + v_uv.y * 5.0 + u_time * 0.5) * 45.0;
      vec3 irid = mix(interference, thinFilmSpectrum(thickness + swirl), 0.35);

      // Blend iridescent reflection over darkened metallic base
      float reflectivity = clamp(0.35 + gradMag * 0.8 + motion * u_p2 * 1.1, 0.25, 1.0);
      vec3 metallicBase = live * (1.0 - u_p3 * 0.55);
      vec3 outCol = mix(metallicBase, irid * (0.45 + 0.85 * luma(live)), u_p3 * reflectivity);
      outCol += irid * pow(gradMag, 1.4) * 0.45;

      gl_FragColor = vec4(applySplit(clamp(outCol, 0.0, 1.0)), 1.0);
    }
  `,

  'vector-flow': `
    void main() {
      vec3 live = texture2D(u_current, v_uv).rgb;
      float scale = mix(32.0, 118.0, u_p1);
      float reach = mix(0.004, 0.026, u_p2);

      // Integrate 5 micro-steps along the orthogonal Sobel tangent field (Line Integral Convolution)
      vec2 pos = v_uv;
      float accum = 0.0;
      float weightSum = 0.0;
      vec3 tintAccum = vec3(0.0);

      for (int i = 0; i < 8; i++) {
        vec2 g = sobelGrad(pos);
        float mag = length(g);
        vec2 tangent = mag > 0.001 ? normalize(vec2(-g.y, g.x)) : vec2(1.0, 0.0);

        // Procedural directional wave pattern aligned to local flow coordinates
        float proj = dot(pos * vec2(u_resolution.x / max(u_resolution.y, 1.0), 1.0), vec2(-tangent.y, tangent.x));
        float stripe = 0.5 + 0.5 * sin(proj * scale * 6.2831 + u_time * 0.6);
        float crispLine = smoothstep(0.38, 0.88, stripe);

        float w = 1.0 - float(i) * 0.09;
        accum += crispLine * w;
        tintAccum += texture2D(u_current, pos).rgb * w;
        weightSum += w;

        pos = clamp(pos + tangent * (reach / 8.0), 0.002, 0.998);
      }

      float fieldVal = accum / weightSum;
      vec3 avgCol = tintAccum / weightSum;
      float L = luma(avgCol);
      float edgeStrength = clamp(length(sobelGrad(v_uv)) * 1.8, 0.0, 1.0);

      // Ink-on-obsidian or chroma-ink rendering
      vec3 inkColor = mix(vec3(0.98, 0.96, 0.92), avgCol * 1.45, u_p3);
      float lineMask = smoothstep(0.32, 0.72, fieldVal * (0.55 + L * 0.85));
      vec3 outCol = mix(vec3(0.03, 0.03, 0.04) + avgCol * 0.14, inkColor, lineMask);
      outCol += vec3(0.95, 0.72, 0.02) * edgeStrength * 0.22;

      gl_FragColor = vec4(applySplit(clamp(outCol, 0.0, 1.0)), 1.0);
    }
  `,

  'phase-hologram': `
    void main() {
      vec3 live = texture2D(u_current, v_uv).rgb;
      float L = luma(live);
      vec2 grad = sobelGrad(v_uv);

      // High-frequency spatial phase extraction
      vec2 e = u_texelSize * 2.5;
      float blurL = (
        luma(texture2D(u_current, v_uv + vec2(-e.x, 0.0)).rgb) +
        luma(texture2D(u_current, v_uv + vec2( e.x, 0.0)).rgb) +
        luma(texture2D(u_current, v_uv + vec2(0.0, -e.y)).rgb) +
        luma(texture2D(u_current, v_uv + vec2(0.0,  e.y)).rgb)
      ) * 0.25;
      float highFreq = L - blurL;

      // Coherent oblique laser reference carrier
      float carrierFreq = 25.0 + u_p1 * 135.0;
      float phaseShift = (L * 3.14159 + highFreq * 8.0) * (0.6 + u_p2 * 3.4);
      float refAngle = dot(v_uv, vec2(0.86, 0.51)) * carrierFreq;
      float fringe = 0.5 + 0.5 * cos(refAngle + phaseShift + u_time * 0.45);
      float fringe2 = 0.5 + 0.5 * cos(dot(v_uv, vec2(-0.5, 0.86)) * carrierFreq * 0.65 - phaseShift);

      float interference = mix(fringe, fringe * fringe2, 0.45);
      float intensity = clamp(L * 0.75 + interference * (0.45 + length(grad) * 0.9), 0.0, 1.0);

      vec3 plateCol;
      if (u_p3 < 0.35) {
        // Silver-halide monochrome hologram
        plateCol = vec3(intensity * 0.96, intensity * 0.95, intensity * 0.92);
      } else if (u_p3 < 0.7) {
        // Deep cobalt laser plate
        plateCol = mix(vec3(0.02, 0.04, 0.10), vec3(0.55, 0.84, 1.0), intensity);
      } else {
        // Dichroic optical glass plate
        vec3 spec = 0.5 + 0.5 * cos(vec3(0.0, 2.1, 4.2) + phaseShift * 1.6 + refAngle * 0.05);
        plateCol = mix(vec3(0.03), spec * (0.4 + L * 0.9), intensity);
      }

      gl_FragColor = vec4(applySplit(clamp(plateCol, 0.0, 1.0)), 1.0);
    }
  `,

  'caustic-lens': `
    void main() {
      vec2 grad = sobelGrad(v_uv);
      float aspect = u_resolution.x / max(u_resolution.y, 1.0);
      vec2 p = vec2(v_uv.x * aspect, v_uv.y);

      // Synthetic molten glass wave surface + scene luminance relief
      float w1 = sin(p.x * 11.0 + u_time * 0.8) * cos(p.y * 9.0 - u_time * 0.6);
      float w2 = sin((p.x + p.y) * 17.0 - u_time * 1.1);
      vec2 waveGrad = vec2(
        cos(p.x * 11.0 + u_time * 0.8) * 0.35 + cos((p.x + p.y) * 17.0 - u_time * 1.1) * 0.2,
        -sin(p.y * 9.0 - u_time * 0.6) * 0.35 + cos((p.x + p.y) * 17.0 - u_time * 1.1) * 0.2
      );

      vec2 normalXY = grad * 1.4 + waveGrad * 0.45;
      float bend = u_p1 * 0.055;
      float disp = u_p2 * 0.65;

      // Snell's-law wavelength-dependent refraction (R < G < B refractive index)
      vec2 uvR = clamp(v_uv - normalXY * bend * (1.0 - disp), 0.002, 0.998);
      vec2 uvG = clamp(v_uv - normalXY * bend, 0.002, 0.998);
      vec2 uvB = clamp(v_uv - normalXY * bend * (1.0 + disp), 0.002, 0.998);

      float r = texture2D(u_current, uvR).r;
      float g = texture2D(u_current, uvG).g;
      float b = texture2D(u_current, uvB).b;
      vec3 refracted = vec3(r, g, b);

      // Estimate ray convergence (caustic focusing) from local normal divergence
      vec2 nR = sobelGrad(v_uv + vec2(u_texelSize.x * 3.0, 0.0));
      vec2 nD = sobelGrad(v_uv + vec2(0.0, u_texelSize.y * 3.0));
      float divergence = length(nR - grad) + length(nD - grad);
      float caustic = pow(clamp(divergence * 2.2 + abs(w1 * w2) * 0.55, 0.0, 1.0), 2.2);

      vec3 causticLight = vec3(1.0, 0.96, 0.88) * caustic * u_p3 * 0.85;
      vec3 outCol = refracted + causticLight;

      gl_FragColor = vec4(applySplit(clamp(outCol, 0.0, 1.0)), 1.0);
    }
  `,

  'planck-contour': `
    // Approximate Planckian blackbody color ramp (0.0 = obsidian, 1.0 = white-hot)
    vec3 blackbodyRamp(float t) {
      vec3 c0 = vec3(0.03, 0.03, 0.05);
      vec3 c1 = vec3(0.42, 0.06, 0.14);
      vec3 c2 = vec3(0.88, 0.28, 0.06);
      vec3 c3 = vec3(0.98, 0.72, 0.12);
      vec3 c4 = vec3(0.99, 0.97, 0.92);
      if (t < 0.25) return mix(c0, c1, t / 0.25);
      if (t < 0.55) return mix(c1, c2, (t - 0.25) / 0.30);
      if (t < 0.82) return mix(c2, c3, (t - 0.55) / 0.27);
      return mix(c3, c4, (t - 0.82) / 0.18);
    }

    void main() {
      vec3 live = texture2D(u_current, v_uv).rgb;
      float L = luma(live);
      float bias = mix(0.65, 1.45, u_p2);
      float temp = clamp(pow(L, 1.0 / bias), 0.0, 1.0);

      // Sample neighbors for clean iso-luminance contour detection without derivatives extension
      float levels = 5.0 + u_p1 * 20.0;
      float qC = floor(temp * levels);
      vec2 stepPx = u_texelSize * (1.0 + u_p3 * 1.8);
      float qR = floor(clamp(pow(luma(texture2D(u_current, v_uv + vec2(stepPx.x, 0.0)).rgb), 1.0 / bias), 0.0, 1.0) * levels);
      float qL = floor(clamp(pow(luma(texture2D(u_current, v_uv - vec2(stepPx.x, 0.0)).rgb), 1.0 / bias), 0.0, 1.0) * levels);
      float qU = floor(clamp(pow(luma(texture2D(u_current, v_uv + vec2(0.0, stepPx.y)).rgb), 1.0 / bias), 0.0, 1.0) * levels);
      float qD = floor(clamp(pow(luma(texture2D(u_current, v_uv - vec2(0.0, stepPx.y)).rgb), 1.0 / bias), 0.0, 1.0) * levels);

      float contour = (qC != qR || qC != qL || qC != qU || qC != qD) ? 1.0 : 0.0;
      vec3 bodyCol = blackbodyRamp(qC / levels);
      vec3 lineCol = mix(vec3(0.98, 0.85, 0.35), vec3(1.0), temp);
      vec3 outCol = mix(bodyCol, lineCol, contour * 0.85);

      gl_FragColor = vec4(applySplit(clamp(outCol, 0.0, 1.0)), 1.0);
    }
  `,

  'entropy-sort': `
    void main() {
      vec3 base = texture2D(u_current, v_uv).rgb;
      float baseL = luma(base);
      float threshold = u_p1;
      float angle = u_p3 * 6.283185;
      vec2 dir = vec2(cos(angle), sin(angle));
      float span = 0.02 + u_p2 * 0.22;

      // Directional gated streak accumulation: pixels above threshold sort & smear along dir
      vec3 sortedCol = base;
      float maxL = baseL;
      float inGate = smoothstep(threshold - 0.08, threshold + 0.08, baseL);

      if (inGate > 0.05) {
        vec3 accum = vec3(0.0);
        float wSum = 0.0;
        for (int i = 0; i < 14; i++) {
          float t = float(i) / 13.0;
          vec2 sampleUv = clamp(v_uv - dir * (t * span), 0.002, 0.998);
          vec3 s = texture2D(u_current, sampleUv).rgb;
          float sL = luma(s);
          float gate = smoothstep(threshold - 0.05, threshold + 0.05, sL);
          float w = gate * (1.0 - t * 0.45);
          accum += s * w;
          wSum += w;
          if (sL > maxL && gate > 0.5) {
            maxL = sL;
          }
        }
        vec3 ribbon = wSum > 0.01 ? accum / wSum : base;
        sortedCol = mix(base, ribbon * (0.9 + 0.2 * maxL), inGate * 0.92);
      }

      gl_FragColor = vec4(applySplit(clamp(sortedCol, 0.0, 1.0)), 1.0);
    }
  `,

  'spatial-room': `
    void main() {
      vec3 live = texture2D(u_current, v_uv).rgb;
      float L = luma(live);
      vec2 grad = sobelGrad(v_uv);
      float edgeMag = length(grad);

      // Multi-scale architectural seam & corner detection
      vec2 e2 = u_texelSize * 4.0;
      float gx2 = luma(texture2D(u_current, v_uv + vec2(e2.x, 0.0)).rgb) -
                  luma(texture2D(u_current, v_uv - vec2(e2.x, 0.0)).rgb);
      float gy2 = luma(texture2D(u_current, v_uv + vec2(0.0, e2.y)).rgb) -
                  luma(texture2D(u_current, v_uv - vec2(0.0, e2.y)).rgb);
      float macroEdge = length(vec2(gx2, gy2));

      float thresh = mix(0.32, 0.06, u_p1);
      float structEdge = smoothstep(thresh, thresh + 0.18, max(edgeMag * 0.85, macroEdge * 1.15));

      // Detect orthogonal structural junctions (corners where horizontal & vertical seams meet)
      float cornerScore = clamp(abs(grad.x * grad.y) * 6.5, 0.0, 1.0);

      // Subtle architectural lidar sweep line
      float sweepPos = fract(u_time * (0.12 + u_p3 * 0.45));
      float sweepBand = exp(-abs(v_uv.y - sweepPos) * 48.0) * step(0.02, u_p3);

      // Subtle camera-space metric reticle overlay
      vec3 baseDim = live * mix(0.88, 0.62, u_p2 * 0.55);
      vec3 edgeLaser = vec3(0.95, 0.72, 0.02) * structEdge * (0.35 + u_p2 * 0.9);
      vec3 cornerGlow = vec3(0.22, 0.86, 0.96) * cornerScore * (0.3 + u_p2 * 0.7);
      vec3 sweepCol = vec3(0.95, 0.72, 0.02) * sweepBand * 0.45;

      vec3 outCol = baseDim + edgeLaser + cornerGlow + sweepCol;
      gl_FragColor = vec4(applySplit(clamp(outCol, 0.0, 1.0)), 1.0);
    }
  `,
};

export function buildOpticalFragmentShader(filterId: string): string {
  const body = FILTER_BODIES[filterId] ?? FILTER_BODIES['slit-scan'];
  return `${COMMON_GLSL}\n${body}`;
}

export function buildCustomFragmentShader(rawShader: string): string {
  const trimmed = rawShader.trim();
  // If user/AI provided a full standalone shader with precision & v_uv, keep it as-is
  if (trimmed.includes('varying vec2 v_uv') && trimmed.includes('precision ')) {
    return trimmed;
  }
  // Strip duplicate precision/varying lines if partially included so COMMON_GLSL doesn't collide
  const stripped = trimmed
    .replace(/^\s*precision\s+(?:lowp|mediump|highp)\s+float\s*;\s*/gm, '')
    .replace(/^\s*varying\s+vec2\s+v_uv\s*;\s*/gm, '');
  return `${COMMON_GLSL}\n${stripped}`;
}
