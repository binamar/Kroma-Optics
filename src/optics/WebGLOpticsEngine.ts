import { FilterParamValues, OPTICAL_FILTERS } from './filters';
import {
  buildCustomFragmentShader,
  buildOpticalFragmentShader,
  COPY_FRAGMENT_SHADER,
  FULLSCREEN_VERTEX_SHADER,
  PREPROCESS_FRAGMENT_SHADER,
  REACTION_DIFFUSION_FRAGMENT_SHADER,
} from './shaders';

interface FBO {
  framebuffer: WebGLFramebuffer;
  texture: WebGLTexture;
  width: number;
  height: number;
}

export interface RenderInput {
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
  sourceWidth: number;
  sourceHeight: number;
  mirror: boolean;
  filterId: string;
  params: FilterParamValues;
  splitRatio: number; // 0 = full filtered, 0..1 = split comparison line
}

export class WebGLOpticsEngine {
  private gl: WebGLRenderingContext;
  private quadBuffer: WebGLBuffer;

  private preprocessProgram: WebGLProgram;
  private copyProgram: WebGLProgram;
  private rdProgram: WebGLProgram;
  private filterPrograms = new Map<string, WebGLProgram>();

  private sourceTexture: WebGLTexture;
  private currentFbo: FBO;
  private atlasFbo: FBO;
  private rdFboA: FBO;
  private rdFboB: FBO;
  private rdIndex = 0;

  private atlasHead = 0;
  private frameCounter = 0;
  private startTime = performance.now();

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', {
      preserveDrawingBuffer: true,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });

    if (!gl) {
      throw new Error('WebGL is not supported in this browser.');
    }
    this.gl = gl;

    // Fullscreen clip-space quad
    const quad = new Float32Array([
      -1, -1,
       1, -1,
      -1,  1,
      -1,  1,
       1, -1,
       1,  1,
    ]);
    const buffer = gl.createBuffer();
    if (!buffer) throw new Error('Failed to create WebGL buffer.');
    this.quadBuffer = buffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

    // Compile core pipeline shaders
    this.preprocessProgram = this.createProgram(FULLSCREEN_VERTEX_SHADER, PREPROCESS_FRAGMENT_SHADER);
    this.copyProgram = this.createProgram(FULLSCREEN_VERTEX_SHADER, COPY_FRAGMENT_SHADER);
    this.rdProgram = this.createProgram(FULLSCREEN_VERTEX_SHADER, REACTION_DIFFUSION_FRAGMENT_SHADER);

    for (const f of OPTICAL_FILTERS) {
      this.filterPrograms.set(
        f.id,
        this.createProgram(FULLSCREEN_VERTEX_SHADER, buildOpticalFragmentShader(f.id))
      );
    }

    // Create textures & FBOs
    this.sourceTexture = this.createTexture(2, 2);
    this.currentFbo = this.createFBO(960, 720);
    // 4x4 grid of 320x240 temporal slices = 1280x960
    this.atlasFbo = this.createFBO(1280, 960);
    // Reaction-diffusion ping-pong buffers
    this.rdFboA = this.createFBO(360, 270);
    this.rdFboB = this.createFBO(360, 270);

    this.seedReactionDiffusion();
  }

  private compileShader(type: number, source: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Failed to create shader.');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
      gl.deleteShader(shader);
      throw new Error(`Shader compilation failed: ${log}`);
    }
    return shader;
  }

  private createProgram(vsSource: string, fsSource: string): WebGLProgram {
    const gl = this.gl;
    const vs = this.compileShader(gl.VERTEX_SHADER, vsSource);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, fsSource);
    const program = gl.createProgram();
    if (!program) throw new Error('Failed to create program.');
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) || 'Unknown link error';
      gl.deleteProgram(program);
      throw new Error(`Program link failed: ${log}`);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return program;
  }

  private createTexture(width: number, height: number): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture();
    if (!tex) throw new Error('Failed to create texture.');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    return tex;
  }

  private createFBO(width: number, height: number): FBO {
    const gl = this.gl;
    const texture = this.createTexture(width, height);
    const framebuffer = gl.createFramebuffer();
    if (!framebuffer) throw new Error('Failed to create framebuffer.');
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { framebuffer, texture, width, height };
  }

  public seedReactionDiffusion(): void {
    const gl = this.gl;
    const { width, height } = this.rdFboA;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const cx = x / width - 0.5;
        const cy = y / height - 0.5;
        const dist = Math.hypot(cx, cy);
        const seed = (Math.sin(x * 0.25) * Math.cos(y * 0.25) > 0.65 || dist < 0.08) ? 1 : 0;
        data[idx] = 255; // U = 1.0
        data[idx + 1] = seed ? 180 : 0; // V seeded
        data[idx + 2] = 0;
        data[idx + 3] = 255;
      }
    }
    for (const fbo of [this.rdFboA, this.rdFboB]) {
      gl.bindTexture(gl.TEXTURE_2D, fbo.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    }
  }

  public registerCustomShader(filterId: string, rawShader: string): { ok: boolean; error?: string } {
    try {
      const fsSource = buildCustomFragmentShader(rawShader);
      const program = this.createProgram(FULLSCREEN_VERTEX_SHADER, fsSource);
      const old = this.filterPrograms.get(filterId);
      if (old) {
        this.gl.deleteProgram(old);
      }
      this.filterPrograms.set(filterId, program);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Shader compilation failed.',
      };
    }
  }

  public unregisterCustomShader(filterId: string): void {
    const prog = this.filterPrograms.get(filterId);
    if (prog) {
      this.gl.deleteProgram(prog);
      this.filterPrograms.delete(filterId);
    }
  }

  public static validateShaderSource(rawShader: string): { ok: boolean; error?: string } {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl');
    if (!gl) {
      return { ok: false, error: 'WebGL is unavailable for shader validation.' };
    }

    const vs = gl.createShader(gl.VERTEX_SHADER);
    const fs = gl.createShader(gl.FRAGMENT_SHADER);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog) {
      return { ok: false, error: 'Unable to allocate WebGL shader validator.' };
    }

    try {
      gl.shaderSource(vs, FULLSCREEN_VERTEX_SHADER);
      gl.compileShader(vs);
      if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
        return { ok: false, error: gl.getShaderInfoLog(vs) || 'Vertex shader error.' };
      }

      const fsSource = buildCustomFragmentShader(rawShader);
      gl.shaderSource(fs, fsSource);
      gl.compileShader(fs);
      if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
        return { ok: false, error: gl.getShaderInfoLog(fs) || 'Fragment shader syntax error.' };
      }

      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        return { ok: false, error: gl.getProgramInfoLog(prog) || 'Shader link error.' };
      }
      return { ok: true };
    } finally {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteProgram(prog);
    }
  }

  private bindQuad(program: WebGLProgram): void {
    const gl = this.gl;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    const posLoc = gl.getAttribLocation(program, 'a_position');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
  }

  public render(input: RenderInput): void {
    const gl = this.gl;
    const { source, sourceWidth, sourceHeight, mirror, filterId, params, splitRatio } = input;
    if (sourceWidth <= 0 || sourceHeight <= 0) return;

    const elapsed = (performance.now() - this.startTime) * 0.001;

    // 1. Upload live source frame to sourceTexture
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sourceTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

    // 2. Preprocess (aspect-cover + optional mirror) into currentFbo
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.currentFbo.framebuffer);
    gl.viewport(0, 0, this.currentFbo.width, this.currentFbo.height);
    this.bindQuad(this.preprocessProgram);
    gl.uniform1i(gl.getUniformLocation(this.preprocessProgram, 'u_source'), 0);
    gl.uniform2f(gl.getUniformLocation(this.preprocessProgram, 'u_sourceSize'), sourceWidth, sourceHeight);
    gl.uniform2f(
      gl.getUniformLocation(this.preprocessProgram, 'u_targetSize'),
      this.currentFbo.width,
      this.currentFbo.height
    );
    gl.uniform1f(gl.getUniformLocation(this.preprocessProgram, 'u_mirror'), mirror ? 1.0 : 0.0);
    gl.uniform1f(gl.getUniformLocation(this.preprocessProgram, 'u_flipY'), 0.0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // 3. Push current frame into the 4x4 Temporal Ring-Buffer Atlas (advance every 2 frames for silky ~0.5s buffer)
    this.frameCounter++;
    if (this.frameCounter % 2 === 0 || this.frameCounter <= 16) {
      this.atlasHead = (this.atlasHead + 1) % 16;
      const col = this.atlasHead % 4;
      const row = Math.floor(this.atlasHead / 4);
      const tileW = this.atlasFbo.width / 4;
      const tileH = this.atlasFbo.height / 4;

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.atlasFbo.framebuffer);
      gl.viewport(col * tileW, row * tileH, tileW, tileH);
      this.bindQuad(this.copyProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.currentFbo.texture);
      gl.uniform1i(gl.getUniformLocation(this.copyProgram, 'u_tex'), 0);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    // 4. Advance Gray-Scott Reaction-Diffusion solver (run 2 steps when Bio-Turing is active)
    if (filterId === 'bio-turing') {
      const steps = 2;
      for (let s = 0; s < steps; s++) {
        const readFbo = this.rdIndex === 0 ? this.rdFboA : this.rdFboB;
        const writeFbo = this.rdIndex === 0 ? this.rdFboB : this.rdFboA;

        gl.bindFramebuffer(gl.FRAMEBUFFER, writeFbo.framebuffer);
        gl.viewport(0, 0, writeFbo.width, writeFbo.height);
        this.bindQuad(this.rdProgram);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, readFbo.texture);
        gl.uniform1i(gl.getUniformLocation(this.rdProgram, 'u_rdPrev'), 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.currentFbo.texture);
        gl.uniform1i(gl.getUniformLocation(this.rdProgram, 'u_current'), 1);

        gl.uniform2f(
          gl.getUniformLocation(this.rdProgram, 'u_texelSize'),
          1.0 / writeFbo.width,
          1.0 / writeFbo.height
        );
        gl.uniform1f(gl.getUniformLocation(this.rdProgram, 'u_feedParam'), params.p1);
        gl.uniform1f(gl.getUniformLocation(this.rdProgram, 'u_time'), elapsed);
        gl.drawArrays(gl.TRIANGLES, 0, 6);

        this.rdIndex = 1 - this.rdIndex;
      }
    }

    // 5. Final Optical Filter Pass to Screen Canvas
    const activeProgram =
      this.filterPrograms.get(filterId) ?? this.filterPrograms.get('slit-scan')!;
    const activeRdFbo = this.rdIndex === 0 ? this.rdFboA : this.rdFboB;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.bindQuad(activeProgram);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.currentFbo.texture);
    gl.uniform1i(gl.getUniformLocation(activeProgram, 'u_current'), 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasFbo.texture);
    gl.uniform1i(gl.getUniformLocation(activeProgram, 'u_atlas'), 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, activeRdFbo.texture);
    gl.uniform1i(gl.getUniformLocation(activeProgram, 'u_rd'), 2);

    gl.uniform2f(
      gl.getUniformLocation(activeProgram, 'u_resolution'),
      this.canvas.width,
      this.canvas.height
    );
    gl.uniform2f(
      gl.getUniformLocation(activeProgram, 'u_texelSize'),
      1.0 / this.currentFbo.width,
      1.0 / this.currentFbo.height
    );
    gl.uniform1f(gl.getUniformLocation(activeProgram, 'u_time'), elapsed);
    gl.uniform1f(gl.getUniformLocation(activeProgram, 'u_atlasHead'), this.atlasHead);
    gl.uniform1f(gl.getUniformLocation(activeProgram, 'u_p1'), params.p1);
    gl.uniform1f(gl.getUniformLocation(activeProgram, 'u_p2'), params.p2);
    gl.uniform1f(gl.getUniformLocation(activeProgram, 'u_p3'), params.p3);
    gl.uniform1f(gl.getUniformLocation(activeProgram, 'u_split'), splitRatio);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  public dispose(): void {
    const gl = this.gl;
    gl.deleteBuffer(this.quadBuffer);
    gl.deleteTexture(this.sourceTexture);
    for (const fbo of [this.currentFbo, this.atlasFbo, this.rdFboA, this.rdFboB]) {
      gl.deleteFramebuffer(fbo.framebuffer);
      gl.deleteTexture(fbo.texture);
    }
    gl.deleteProgram(this.preprocessProgram);
    gl.deleteProgram(this.copyProgram);
    gl.deleteProgram(this.rdProgram);
    for (const prog of this.filterPrograms.values()) {
      gl.deleteProgram(prog);
    }
  }
}
