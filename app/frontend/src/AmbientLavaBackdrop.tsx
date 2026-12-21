import { useEffect, useRef, useState } from "react";

type RGB = [number, number, number];

type Props = {
  imageSrc?: string;
};

const DEFAULT_PALETTE: [RGB, RGB, RGB, RGB] = [
  [0.44, 0.27, 0.11], // warm tungsten amber
  [0.29, 0.17, 0.12], // deep darkroom umber
  [0.16, 0.19, 0.29], // midnight optical slate
  [0.36, 0.22, 0.14], // sepia bronze
];

const VERTEX_SHADER = `
  attribute vec2 a_position;
  varying vec2 v_uv;
  void main() {
    v_uv = a_position * 0.5 + 0.5;
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  precision highp float;

  varying vec2 v_uv;
  uniform float u_time;
  uniform float u_aspect;
  uniform vec3 u_c0;
  uniform vec3 u_c1;
  uniform vec3 u_c2;
  uniform vec3 u_c3;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  // Smooth soft metaball field for organic lava-lamp wax drift
  float blob(vec2 p, vec2 center, vec2 radii, float angle) {
    vec2 d = p - center;
    float c = cos(angle);
    float s = sin(angle);
    d = mat2(c, -s, s, c) * d;
    d /= radii;
    return exp(-dot(d, d) * 1.45);
  }

  void main() {
    vec2 uv = v_uv;
    vec2 p = vec2((uv.x - 0.5) * u_aspect, uv.y - 0.5);
    float t = u_time * 0.44;

    // 5 buoyant lava-lamp wax blobs rising, sinking, stretching & merging organically
    vec2 b0Pos = vec2(sin(t * 0.72) * 0.48 * u_aspect, cos(t * 0.53) * 0.40 + 0.08);
    vec2 b1Pos = vec2(cos(t * 0.58 + 1.4) * 0.50 * u_aspect, sin(t * 0.64 + 0.7) * 0.42 - 0.06);
    vec2 b2Pos = vec2(sin(t * 0.46 + 2.8) * 0.44 * u_aspect, cos(t * 0.71 + 2.1) * 0.40);
    vec2 b3Pos = vec2(cos(t * 0.62 + 4.1) * 0.48 * u_aspect, sin(t * 0.49 + 3.5) * 0.36 + 0.08);
    vec2 b4Pos = vec2(sin(t * 0.39 + 5.2) * 0.34 * u_aspect, cos(t * 0.44 + 1.1) * 0.34 - 0.06);

    float m0 = blob(p, b0Pos, vec2(0.46 + 0.09 * sin(t), 0.38 + 0.07 * cos(t * 1.2)), t * 0.34);
    float m1 = blob(p, b1Pos, vec2(0.44 + 0.08 * cos(t * 0.9), 0.50 + 0.08 * sin(t * 0.8)), -t * 0.28);
    float m2 = blob(p, b2Pos, vec2(0.40 + 0.07 * sin(t * 1.1), 0.46 + 0.09 * cos(t * 0.7)), t * 0.24);
    float m3 = blob(p, b3Pos, vec2(0.50 + 0.08 * cos(t * 0.7), 0.36 + 0.08 * sin(t * 1.1)), -t * 0.36);
    float m4 = blob(p, b4Pos, vec2(0.38, 0.42), t * 0.22);

    // Organic metaball field sum creates cohesive lava-wax pooling
    float field = m0 + m1 + m2 + m3 + m4 * 0.85;
    float wax = smoothstep(0.22, 1.38, field);

    // Weighted blend of extracted photo colors
    vec3 colSum =
      u_c0 * (m0 + m4 * 0.45) +
      u_c1 * (m1 + m4 * 0.35) +
      u_c2 * m2 +
      u_c3 * m3 +
      vec3(0.001);
    vec3 blobColor = colSum / (m0 + m1 + m2 + m3 + m4 * 0.8 + 0.001);

    // Deep rich darkroom ambient base tinted softly by the photo's average warmth
    vec3 avgTint = (u_c0 + u_c1 + u_c2 + u_c3) * 0.25;
    vec3 baseCol = mix(vec3(0.032, 0.032, 0.038), avgTint * 0.28, 0.6);

    // Combine deep trough + buoyant illuminated wax blobs
    vec3 color = mix(baseCol, blobColor * 1.06, wax * 0.9);

    // Gentle warm bloom near upper-left / off-center + deep corner darkroom vignette
    float vig = smoothstep(1.38, 0.18, length(p * vec2(0.85, 1.05)));
    color *= mix(0.42, 1.08, vig);

    // Subtle top edge darkening so floating top-bar text always keeps high contrast
    float topScrim = smoothstep(1.0, 0.82, uv.y);
    color *= mix(0.62, 1.0, topScrim);

    // Micro-dither eliminates 8-bit gradient banding on dark monitors
    float dither = (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
    gl_FragColor = vec4(clamp(color + dither, 0.0, 1.0), 1.0);
  }
`;

function compileShader(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function tuneDarkroomSwatch(r: number, g: number, b: number, fallbackBoost: number): RGB {
  // Normalize 0..255 into rich, moody darkroom luminance so the backdrop never washes out the photo
  let rn = r / 255;
  let gn = g / 255;
  let bn = b / 255;

  const avg = (rn + gn + bn) / 3;
  // Slightly enrich saturation for colorful photos while keeping monochrome scans sleek & warm-neutral
  const satBoost = 1.55;
  rn = Math.max(0, Math.min(1, avg + (rn - avg) * satBoost));
  gn = Math.max(0, Math.min(1, avg + (gn - avg) * satBoost));
  bn = Math.max(0, Math.min(1, avg + (bn - avg) * satBoost));

  // Target luminous darkroom range (~0.18 to ~0.46) matching rich studio amber/umber/slate atmosphere
  const lum = 0.2126 * rn + 0.7152 * gn + 0.0722 * bn;
  const targetLum = Math.max(0.18, Math.min(0.42, lum * 0.72 + fallbackBoost));
  const scale = lum > 0.02 ? targetLum / lum : 1;

  return [
    Math.min(0.58, rn * scale),
    Math.min(0.54, gn * scale),
    Math.min(0.56, bn * scale),
  ];
}

function extractPaletteFromImage(src: string): Promise<[RGB, RGB, RGB, RGB]> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const size = 24;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          resolve(DEFAULT_PALETTE);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        // Sample 4 spatial quadrants so each lava blob carries a genuine color region of the photo
        const sums: [number, number, number, number][] = [
          [0, 0, 0, 0],
          [0, 0, 0, 0],
          [0, 0, 0, 0],
          [0, 0, 0, 0],
        ];

        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const idx = (y * size + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const q = (y >= size / 2 ? 2 : 0) + (x >= size / 2 ? 1 : 0);
            // Weight more chromatic mid-tone pixels slightly higher so true color shines through
            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            const chroma = (maxC - minC) / 255;
            const weight = 1 + chroma * 2.8;
            sums[q][0] += r * weight;
            sums[q][1] += g * weight;
            sums[q][2] += b * weight;
            sums[q][3] += weight;
          }
        }

        const boosts = [0.16, 0.12, 0.09, 0.14];
        const palette = sums.map((s, i) => {
          const w = Math.max(s[3], 1);
          return tuneDarkroomSwatch(s[0] / w, s[1] / w, s[2] / w, boosts[i]);
        }) as [RGB, RGB, RGB, RGB];

        resolve(palette);
      } catch {
        resolve(DEFAULT_PALETTE);
      }
    };
    img.onerror = () => resolve(DEFAULT_PALETTE);
    img.src = src;
  });
}

export default function AmbientLavaBackdrop({ imageSrc }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [fallbackCss, setFallbackCss] = useState<string>();
  const targetColorsRef = useRef<[RGB, RGB, RGB, RGB]>(DEFAULT_PALETTE);
  const currentColorsRef = useRef<[RGB, RGB, RGB, RGB]>([
    [...DEFAULT_PALETTE[0]],
    [...DEFAULT_PALETTE[1]],
    [...DEFAULT_PALETTE[2]],
    [...DEFAULT_PALETTE[3]],
  ]);

  // Extract photo-matched palette whenever the displayed image changes, or return to warm darkroom tungsten on idle.
  useEffect(() => {
    if (!imageSrc) {
      targetColorsRef.current = DEFAULT_PALETTE;
      setFallbackCss(undefined);
      return;
    }
    let cancelled = false;
    void extractPaletteFromImage(imageSrc).then((palette) => {
      if (cancelled) return;
      targetColorsRef.current = palette;
      const toCss = ([r, g, b]: RGB) =>
        `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;
      setFallbackCss(
        `radial-gradient(circle at 24% 26%, ${toCss(palette[0])} 0%, transparent 56%), radial-gradient(circle at 78% 70%, ${toCss(palette[1])} 0%, transparent 58%), radial-gradient(circle at 72% 24%, ${toCss(palette[2])} 0%, transparent 54%), #09090b`
      );
    });
    return () => {
      cancelled = true;
    };
  }, [imageSrc]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl", { alpha: false, antialias: false, powerPreference: "low-power" });
    if (!gl) return;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const posLoc = gl.getAttribLocation(program, "a_position");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const uTime = gl.getUniformLocation(program, "u_time");
    const uAspect = gl.getUniformLocation(program, "u_aspect");
    const uColors = [
      gl.getUniformLocation(program, "u_c0"),
      gl.getUniformLocation(program, "u_c1"),
      gl.getUniformLocation(program, "u_c2"),
      gl.getUniformLocation(program, "u_c3"),
    ];

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const startTime = performance.now();
    let rafId = 0;
    let alive = true;

    const resize = () => {
      // Half-resolution internal buffer is super silky for soft ambient gradients and feather-light on GPU
      const targetW = Math.max(160, Math.round(window.innerWidth * 0.5));
      const targetH = Math.max(120, Math.round(window.innerHeight * 0.5));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    const draw = () => {
      if (!alive) return;
      resize();

      // Smoothly interpolate current lava colors toward newly extracted photo colors
      const cur = currentColorsRef.current;
      const tgt = targetColorsRef.current;
      const lerp = reducedMotion ? 0.25 : 0.045;
      for (let i = 0; i < 4; i++) {
        cur[i][0] += (tgt[i][0] - cur[i][0]) * lerp;
        cur[i][1] += (tgt[i][1] - cur[i][1]) * lerp;
        cur[i][2] += (tgt[i][2] - cur[i][2]) * lerp;
        gl.uniform3f(uColors[i], cur[i][0], cur[i][1], cur[i][2]);
      }

      const elapsed = reducedMotion ? 2.4 : (performance.now() - startTime) / 1000;
      gl.uniform1f(uTime, elapsed);
      gl.uniform1f(uAspect, canvas.width / Math.max(canvas.height, 1));
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      alive = false;
      window.cancelAnimationFrame(rafId);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, []);

  return (
    <div
      className="ambient-lava-layer"
      style={fallbackCss ? { background: fallbackCss } : undefined}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="ambient-lava-canvas" />
    </div>
  );
}
