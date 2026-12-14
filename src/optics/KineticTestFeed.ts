/**
 * Procedural 60fps optical studio test feed rendered onto a 2D canvas.
 * Supports both an abstract kinetic light feed (for temporal/spectral shaders)
 * and a perspective architectural room scene (for spatial room area metrology).
 */
export class KineticTestFeed {
  public readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private startTime = performance.now();

  constructor(width = 960, height = 720) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D context unavailable for KineticTestFeed');
    }
    this.ctx = ctx;
  }

  public renderFrame(mode: 'abstract' | 'room' = 'abstract'): void {
    if (mode === 'room') {
      this.renderRoomScene();
      return;
    }
    this.renderAbstractScene();
  }

  private renderRoomScene(): void {
    const { width, height } = this.canvas;
    const ctx = this.ctx;
    const t = (performance.now() - this.startTime) * 0.001;

    // Subtle camera breathing motion
    const swayX = Math.sin(t * 0.5) * 6;
    const swayY = Math.cos(t * 0.35) * 4;

    // Back wall corners in perspective
    const bwLeft = width * 0.23 + swayX;
    const bwRight = width * 0.77 + swayX;
    const bwTop = height * 0.17 + swayY;
    const bwBottom = height * 0.62 + swayY;

    // Ceiling
    ctx.fillStyle = '#1b1d24';
    ctx.fillRect(0, 0, width, height);

    // Back wall
    const wallGrad = ctx.createLinearGradient(0, bwTop, 0, bwBottom);
    wallGrad.addColorStop(0, '#363b47');
    wallGrad.addColorStop(1, '#262932');
    ctx.fillStyle = wallGrad;
    ctx.fillRect(bwLeft, bwTop, bwRight - bwLeft, bwBottom - bwTop);

    // Left wall
    ctx.fillStyle = '#2d313b';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(bwLeft, bwTop);
    ctx.lineTo(bwLeft, bwBottom);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();

    // Right wall
    ctx.fillStyle = '#242730';
    ctx.beginPath();
    ctx.moveTo(width, 0);
    ctx.lineTo(bwRight, bwTop);
    ctx.lineTo(bwRight, bwBottom);
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fill();

    // Floor plane with perspective tiles
    const floorGrad = ctx.createLinearGradient(0, bwBottom, 0, height);
    floorGrad.addColorStop(0, '#2a241e');
    floorGrad.addColorStop(1, '#4a3d31');
    ctx.fillStyle = floorGrad;
    ctx.beginPath();
    ctx.moveTo(bwLeft, bwBottom);
    ctx.lineTo(bwRight, bwBottom);
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fill();

    // Floor perspective tile grid
    ctx.strokeStyle = 'rgba(255, 244, 224, 0.2)';
    ctx.lineWidth = 1.5;
    const cols = 6;
    for (let i = 1; i < cols; i++) {
      const f = i / cols;
      const topX = bwLeft + (bwRight - bwLeft) * f;
      const botX = width * f;
      ctx.beginPath();
      ctx.moveTo(topX, bwBottom);
      ctx.lineTo(botX, height);
      ctx.stroke();
    }
    const rows = 5;
    for (let r = 1; r < rows; r++) {
      const p = Math.pow(r / rows, 1.45);
      const y = bwBottom + (height - bwBottom) * p;
      const leftX = bwLeft * (1 - p);
      const rightX = bwRight + (width - bwRight) * p;
      ctx.beginPath();
      ctx.moveTo(leftX, y);
      ctx.lineTo(rightX, y);
      ctx.stroke();
    }

    // Standard interior door on back wall (provides architectural scale cue)
    const doorW = (bwRight - bwLeft) * 0.23;
    const doorH = (bwBottom - bwTop) * 0.78;
    const doorX = bwLeft + (bwRight - bwLeft) * 0.14;
    const doorY = bwBottom - doorH;
    ctx.fillStyle = '#474c59';
    ctx.fillRect(doorX, doorY, doorW, doorH);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(doorX, doorY, doorW, doorH);
    // Door handle
    ctx.fillStyle = '#e5c158';
    ctx.fillRect(doorX + doorW * 0.84, doorY + doorH * 0.52, 8, 4);

    // Window on right side of back wall casting sunlight onto the floor
    const winW = (bwRight - bwLeft) * 0.34;
    const winH = (bwBottom - bwTop) * 0.48;
    const winX = bwLeft + (bwRight - bwLeft) * 0.54;
    const winY = bwTop + (bwBottom - bwTop) * 0.18;
    const winGrad = ctx.createLinearGradient(winX, winY, winX + winW, winY + winH);
    winGrad.addColorStop(0, '#9ac5e8');
    winGrad.addColorStop(1, '#d7e8f7');
    ctx.fillStyle = winGrad;
    ctx.fillRect(winX, winY, winW, winH);
    ctx.strokeStyle = '#1d2028';
    ctx.lineWidth = 3;
    ctx.strokeRect(winX, winY, winW, winH);

    // Sunlit rug / floor patch for crisp edge contrast
    const rugTL = { x: bwLeft + (bwRight - bwLeft) * 0.25, y: bwBottom + (height - bwBottom) * 0.22 };
    const rugTR = { x: bwLeft + (bwRight - bwLeft) * 0.78, y: bwBottom + (height - bwBottom) * 0.22 };
    const rugBR = { x: width * 0.82, y: bwBottom + (height - bwBottom) * 0.78 };
    const rugBL = { x: width * 0.18, y: bwBottom + (height - bwBottom) * 0.78 };
    ctx.fillStyle = 'rgba(222, 198, 165, 0.24)';
    ctx.beginPath();
    ctx.moveTo(rugTL.x, rugTL.y);
    ctx.lineTo(rugTR.x, rugTR.y);
    ctx.lineTo(rugBR.x, rugBR.y);
    ctx.lineTo(rugBL.x, rugBL.y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.stroke();

    // Baseboard seam line
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, height);
    ctx.lineTo(bwLeft, bwBottom);
    ctx.lineTo(bwRight, bwBottom);
    ctx.lineTo(width, height);
    ctx.stroke();
  }

  private renderAbstractScene(): void {
    const { width, height } = this.canvas;
    const ctx = this.ctx;
    const t = (performance.now() - this.startTime) * 0.001;

    // Deep studio gradient backdrop
    const bg = ctx.createRadialGradient(
      width * (0.5 + 0.14 * Math.sin(t * 0.4)),
      height * (0.45 + 0.1 * Math.cos(t * 0.3)),
      width * 0.05,
      width * 0.5,
      height * 0.5,
      width * 0.78
    );
    bg.addColorStop(0, '#2a2833');
    bg.addColorStop(0.55, '#121218');
    bg.addColorStop(1, '#060608');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Architectural studio light bars
    ctx.save();
    ctx.translate(width * 0.5, height * 0.5);
    ctx.rotate(t * 0.18);
    for (let i = -3; i <= 3; i++) {
      const y = i * 74 + Math.sin(t * 1.1 + i) * 18;
      const alpha = 0.14 + 0.12 * Math.sin(t * 0.9 + i * 0.7);
      ctx.fillStyle = `rgba(255, 244, 224, ${alpha.toFixed(3)})`;
      ctx.fillRect(-width * 0.45, y - 6, width * 0.9, 12);
    }
    ctx.restore();

    // Moving high-contrast optical prism & glass spheres
    const orbs = [
      {
        x: width * (0.5 + 0.28 * Math.sin(t * 0.85)),
        y: height * (0.5 + 0.22 * Math.cos(t * 1.15)),
        r: Math.min(width, height) * 0.17,
        c1: '#fff7e6',
        c2: '#e17a36',
        c3: '#181822',
      },
      {
        x: width * (0.5 - 0.26 * Math.cos(t * 0.7)),
        y: height * (0.48 + 0.24 * Math.sin(t * 0.95)),
        r: Math.min(width, height) * 0.13,
        c1: '#e6f5ff',
        c2: '#3b82f6',
        c3: '#090b12',
      },
      {
        x: width * (0.5 + 0.16 * Math.sin(t * 1.6 + 1.2)),
        y: height * (0.52 - 0.28 * Math.cos(t * 0.8 + 0.5)),
        r: Math.min(width, height) * 0.095,
        c1: '#ffffff',
        c2: '#f2b705',
        c3: '#14110b',
      },
    ];

    for (const orb of orbs) {
      const grad = ctx.createRadialGradient(
        orb.x - orb.r * 0.3,
        orb.y - orb.r * 0.3,
        orb.r * 0.08,
        orb.x,
        orb.y,
        orb.r
      );
      grad.addColorStop(0, orb.c1);
      grad.addColorStop(0.55, orb.c2);
      grad.addColorStop(1, orb.c3);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Sharp rotating calibration rings
    ctx.save();
    ctx.translate(width * 0.5, height * 0.5);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 3;
    for (let ring = 0; ring < 3; ring++) {
      const radius = Math.min(width, height) * (0.18 + ring * 0.095);
      const startAngle = t * (ring % 2 === 0 ? 0.7 : -0.55) + ring;
      ctx.beginPath();
      ctx.arc(0, 0, radius, startAngle, startAngle + Math.PI * 1.25);
      ctx.stroke();
    }
    ctx.restore();
  }
}
