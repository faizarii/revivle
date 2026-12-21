import { useEffect, useRef, useState } from "react";
import gsap from "gsap";

type Props = {
  beforeSrc: string;
  afterSrc?: string;
  aspectRatio: number;
  onRevealComplete?: () => void;
};

const VERTEX_SHADER = `
  attribute vec2 a_position;
  varying vec2 v_uv;
  void main() {
    v_uv = a_position * 0.5 + 0.5;
    v_uv.y = 1.0 - v_uv.y;
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  precision highp float;

  varying vec2 v_uv;
  uniform sampler2D u_before;
  uniform sampler2D u_after;
  uniform float u_hasBefore;
  uniform float u_hasAfter;
  uniform float u_time;
  uniform float u_reveal;
  uniform float u_aspect;

  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

  float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
    vec3 i  = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);
    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;
    i = mod289(i);
    vec4 p = permute(permute(permute(
              i.z + vec4(0.0, i1.z, i2.z, 1.0))
            + i.y + vec4(0.0, i1.y, i2.y, 1.0))
            + i.x + vec4(0.0, i1.x, i2.x, 1.0));
    float n_ = 0.142857142857;
    vec3 ns = n_ * D.wyz - D.xzx;
    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);
    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  vec3 sampleBlurred(sampler2D tex, vec2 uv, float radius) {
    if (radius <= 0.0005) return texture2D(tex, uv).rgb;
    vec3 acc = texture2D(tex, uv).rgb * 0.22;
    float weightSum = 0.22;
    for (int i = 0; i < 12; i++) {
      float angle = float(i) * 0.5235987756 + u_time * 0.15;
      vec2 dir = vec2(cos(angle) / max(u_aspect, 0.5), sin(angle));
      acc += texture2D(tex, clamp(uv + dir * radius * 0.55, 0.002, 0.998)).rgb * 0.04;
      acc += texture2D(tex, clamp(uv + dir * radius, 0.002, 0.998)).rgb * 0.025;
      weightSum += 0.065;
    }
    return acc / weightSum;
  }

  void main() {
    vec2 uv = v_uv;
    vec2 p = vec2((uv.x - 0.5) * u_aspect, uv.y - 0.5);

    // Dual-octave organic fluid turbulence (Nano Banana / Gemini liquid prism aura)
    float n1 = snoise(vec3(p * 1.9, u_time * 0.42));
    float n2 = snoise(vec3(p * 3.8 + vec2(n1 * 0.7, -n1 * 0.6), u_time * 0.65));
    float flow = n1 * 0.6 + n2 * 0.4;

    // Diagonal + noise-warped generative reveal wave front
    float sweepCoord = uv.x * 0.48 + uv.y * 0.52 + flow * 0.14;
    float threshold = mix(-0.35, 1.38, u_reveal);
    float mask = smoothstep(threshold - 0.26, threshold + 0.08, sweepCoord);
    // mask = 1.0 means still processing/shimmering; mask = 0.0 means crystallized & sharp

    // Subtle luminous leading crest right where pixels sharpen
    float crest = smoothstep(0.28, 0.0, abs(sweepCoord - threshold)) * smoothstep(0.0, 0.08, u_reveal) * smoothstep(1.0, 0.88, u_reveal);

    // Liquid micro-refraction during shimmer phase
    vec2 warp = vec2(n1, n2) * 0.012 * mask;
    float blurRadius = 0.036 * mask;

    vec3 beforeCol = u_hasBefore > 0.5
      ? sampleBlurred(u_before, clamp(uv + warp, 0.002, 0.998), blurRadius)
      : vec3(0.06, 0.06, 0.08);

    vec3 afterCol = u_hasAfter > 0.5
      ? sampleBlurred(u_after, clamp(uv + warp * 0.35, 0.002, 0.998), blurRadius * 0.45)
      : beforeCol;

    // Smooth continuous Gemini / Nano Banana spectral aurora waves (zero wrap seams)
    vec3 cAzure  = vec3(0.30, 0.57, 0.98);
    vec3 cViolet = vec3(0.64, 0.45, 0.96);
    vec3 cRose   = vec3(0.92, 0.44, 0.58);
    vec3 cGold   = vec3(0.96, 0.74, 0.34);

    float w1 = 0.5 + 0.5 * sin(flow * 2.4 + uv.x * 2.6 + u_time * 0.85);
    float w2 = 0.5 + 0.5 * cos(flow * 2.1 - uv.y * 2.4 + u_time * 0.65);
    float w3 = 0.5 + 0.5 * sin((uv.x - uv.y) * 2.2 - flow * 1.8 - u_time * 0.55);

    vec3 prism = mix(cAzure, cViolet, w1);
    prism = mix(prism, cRose, w2 * 0.58);
    prism = mix(prism, cGold, pow(w3, 2.0) * 0.52);

    // Sweeping diagonal specular shimmer band across the blurred canvas
    float bandPos = fract(u_time * 0.34);
    float bandDist = abs((uv.x * 0.65 + uv.y * 0.35) - (bandPos * 1.65 - 0.32));
    float shimmerBand = exp(-bandDist * bandDist * 22.0) * 0.42;

    // Soft glowing stardust motes inside the generative veil
    vec2 sparkleGrid = floor(uv * vec2(28.0 * u_aspect, 28.0));
    vec2 sparkleUv = fract(uv * vec2(28.0 * u_aspect, 28.0)) - 0.5;
    float rnd = hash21(sparkleGrid);
    float twinkle = pow(max(0.0, sin(u_time * (2.0 + rnd * 2.8) + rnd * 28.0)), 7.0);
    float dist = length(sparkleUv);
    float star = (exp(-dist * dist * 42.0) * 0.65 + smoothstep(0.18, 0.0, dist) * 0.45) * twinkle * step(0.87, rnd);

    // Combine diffused original with liquid prism veil during processing
    float luma = dot(beforeCol, vec3(0.299, 0.587, 0.114));
    vec3 processingCol = mix(beforeCol * 0.74, prism * (0.48 + luma * 0.68), 0.52);
    processingCol += prism * shimmerBand;
    processingCol += mix(vec3(1.0, 0.98, 0.94), prism, 0.45) * star * 0.9;

    // Subtle inner luminous edge frame while active
    float edge = max(
      smoothstep(0.06, 0.0, min(uv.x, 1.0 - uv.x)),
      smoothstep(0.06, 0.0, min(uv.y, 1.0 - uv.y))
    );
    processingCol += prism * edge * 0.32;

    // Blend smoothly between sharp restored output and luminous processing veil
    vec3 finalCol = mix(afterCol, processingCol, mask);

    // Bright pearlescent crest along the exact reveal frontier
    finalCol += mix(vec3(1.0, 0.97, 0.90), prism, 0.5) * crest * 0.58;

    gl_FragColor = vec4(clamp(finalCol, 0.0, 1.0), 1.0);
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

function createTexture(gl: WebGLRenderingContext, image: HTMLImageElement) {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  return tex;
}

export default function NanoBananaShader({
  beforeSrc,
  afterSrc,
  aspectRatio,
  onRevealComplete,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [fallback, setFallback] = useState(false);
  const revealRef = useRef({ value: 0 });
  const afterTexRef = useRef<WebGLTexture | null>(null);
  const glRef = useRef<WebGLRenderingContext | null>(null);
  const hasAfterRef = useRef(false);
  const callbackRef = useRef(onRevealComplete);
  callbackRef.current = onRevealComplete;

  // Respect prefers-reduced-motion cleanly.
  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Initialize WebGL context & render loop.
  useEffect(() => {
    if (reducedMotion) {
      setFallback(true);
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: true,
      powerPreference: "high-performance",
    });
    if (!gl) {
      setFallback(true);
      return;
    }
    glRef.current = gl;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) {
      setFallback(true);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      setFallback(true);
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      setFallback(true);
      return;
    }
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

    const uBefore = gl.getUniformLocation(program, "u_before");
    const uAfter = gl.getUniformLocation(program, "u_after");
    const uHasBefore = gl.getUniformLocation(program, "u_hasBefore");
    const uHasAfter = gl.getUniformLocation(program, "u_hasAfter");
    const uTime = gl.getUniformLocation(program, "u_time");
    const uReveal = gl.getUniformLocation(program, "u_reveal");
    const uAspect = gl.getUniformLocation(program, "u_aspect");

    gl.uniform1i(uBefore, 0);
    gl.uniform1i(uAfter, 1);

    let beforeTex: WebGLTexture | null = null;
    let hasBefore = false;
    let alive = true;

    const beforeImg = new Image();
    beforeImg.crossOrigin = "anonymous";
    beforeImg.onload = () => {
      if (!alive || !glRef.current) return;
      beforeTex = createTexture(gl, beforeImg);
      hasBefore = !!beforeTex;
    };
    beforeImg.src = beforeSrc;

    const startTime = performance.now();
    let rafId = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(2, Math.round(rect.width * dpr));
      const targetH = Math.max(2, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    const render = () => {
      if (!alive) return;
      resize();

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, beforeTex);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, afterTexRef.current);

      const elapsed = (performance.now() - startTime) / 1000;
      gl.uniform1f(uHasBefore, hasBefore ? 1 : 0);
      gl.uniform1f(uHasAfter, hasAfterRef.current ? 1 : 0);
      gl.uniform1f(uTime, elapsed);
      gl.uniform1f(uReveal, revealRef.current.value);
      gl.uniform1f(uAspect, canvas.width / Math.max(canvas.height, 1));

      gl.drawArrays(gl.TRIANGLES, 0, 6);
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      alive = false;
      window.cancelAnimationFrame(rafId);
      if (beforeTex) gl.deleteTexture(beforeTex);
      if (afterTexRef.current) {
        gl.deleteTexture(afterTexRef.current);
        afterTexRef.current = null;
      }
      hasAfterRef.current = false;
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      glRef.current = null;
    };
  }, [beforeSrc, reducedMotion]);

  // Trigger smooth GSAP liquid-to-crystal reveal when afterSrc arrives.
  useEffect(() => {
    if (!afterSrc) {
      revealRef.current.value = 0;
      hasAfterRef.current = false;
      return;
    }

    if (fallback || reducedMotion) {
      const timer = window.setTimeout(() => callbackRef.current?.(), reducedMotion ? 120 : 950);
      return () => window.clearTimeout(timer);
    }

    let cancelled = false;
    let tween: gsap.core.Tween | null = null;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (cancelled || !glRef.current) return;
      const gl = glRef.current;
      if (afterTexRef.current) gl.deleteTexture(afterTexRef.current);
      afterTexRef.current = createTexture(gl, img);
      hasAfterRef.current = !!afterTexRef.current;
      revealRef.current.value = 0;
      tween = gsap.to(revealRef.current, {
        value: 1,
        duration: 1.25,
        ease: "power2.inOut",
        onComplete: () => {
          if (!cancelled) callbackRef.current?.();
        },
      });
    };
    img.onerror = () => {
      if (!cancelled) callbackRef.current?.();
    };
    img.src = afterSrc;

    return () => {
      cancelled = true;
      tween?.kill();
    };
  }, [afterSrc, fallback, reducedMotion]);

  if (fallback) {
    return (
      <div
        className={`nano-fallback ${afterSrc ? "is-revealing" : ""}`}
        style={{ aspectRatio }}
      >
        <img className="nano-fallback-img" src={afterSrc ?? beforeSrc} alt="" draggable={false} />
        <div className="nano-fallback-veil" aria-hidden="true" />
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      className="nano-canvas"
      style={{ aspectRatio }}
      aria-hidden="true"
    />
  );
}
