import baseUrl from '../images/drama-assistant.webp';
import eyesUrl from '../images/drama-assistant-eyes.webp';
import mouthUrl from '../images/drama-assistant-mouth.webp';

export type DramaAssistantMood =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'happy'
  | 'sad'
  | 'surprised'
  | 'sleepy';

export interface DramaAssistantInput {
  expression: DramaAssistantMood;
  look: { x: number; y: number };
  talking: boolean;
  reduced: boolean;
}

export interface DramaAssistantTextures {
  base: HTMLImageElement;
  eyes: HTMLImageElement;
  mouth: HTMLImageElement;
  decals: HTMLImageElement;
}

const SIZE = 512;
const VARIANTS = 6;
const EYES_BOX = [120, 224, 352, 328] as const;
const MOUTH_BOX = [192, 300, 272, 360] as const;
const EXPRESSIONS: Record<DramaAssistantMood, { eyes: number; mouth: number }> = {
  idle: { eyes: 0, mouth: 0 },
  listening: { eyes: 5, mouth: 0 },
  thinking: { eyes: 4, mouth: 4 },
  happy: { eyes: 1, mouth: 2 },
  sad: { eyes: 3, mouth: 3 },
  surprised: { eyes: 4, mouth: 5 },
  sleepy: { eyes: 1, mouth: 0 },
};
const FRAME = 0.9;
const BADGE = { x: 238, y: 386, halfWidth: 34, length: 72 };
const FLIP_DURATION = 1.15;
const FLIP_TAKEOFF = 0.14;
const FLIP_LAND = 0.76;
const FLIP_LIFT = 0.55;
const MOUTH_CYCLE = [2, 5, 4, 0, 2, 5];

const MOODS: Record<
  DramaAssistantMood,
  { tilt: number; shiftY: number; follow: number; gaze: { x: number; y: number }; blink: boolean }
> = {
  idle: { tilt: 0, shiftY: 0, follow: 1, gaze: { x: 0, y: 0 }, blink: true },
  listening: { tilt: 0.035, shiftY: -0.006, follow: 1.2, gaze: { x: 0, y: 0 }, blink: true },
  thinking: { tilt: -0.085, shiftY: -0.004, follow: 0.25, gaze: { x: -0.7, y: -0.8 }, blink: true },
  happy: { tilt: 0.05, shiftY: -0.01, follow: 0.6, gaze: { x: 0, y: 0 }, blink: false },
  sad: { tilt: 0.07, shiftY: 0.014, follow: 0.3, gaze: { x: 0.2, y: 0.7 }, blink: false },
  surprised: { tilt: -0.02, shiftY: -0.012, follow: 0.8, gaze: { x: 0, y: -0.2 }, blink: false },
  sleepy: { tilt: 0.11, shiftY: 0.018, follow: 0, gaze: { x: 0, y: 0.6 }, blink: false },
};

const VERTEX_SHADER = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uBase;
uniform sampler2D uEyes;
uniform sampler2D uMouth;
uniform sampler2D uDecals;
uniform vec4 uBadge;
uniform float uBadgeRot;
uniform vec4 uEyesBox;
uniform vec4 uMouthBox;
uniform float uVariants;
uniform vec3 uEyesMix;
uniform vec3 uMouthMix;
uniform vec4 uFrame;
uniform float uHeadRot;
uniform vec2 uHeadShift;
uniform vec2 uFaceShift;
uniform float uBreath;
uniform vec2 uHair;
uniform float uAhoge;
uniform vec2 uSquash;
uniform float uLift;
uniform vec4 uFlip;

vec2 rot(vec2 p, vec2 c, float a) {
  float s = sin(a);
  float k = cos(a);
  p -= c;
  return vec2(k * p.x - s * p.y, s * p.x + k * p.y) + c;
}

vec4 feature(sampler2D atlas, vec4 box, vec3 m, vec2 p) {
  vec2 e = (p - box.xy) / (box.zw - box.xy);
  if (e.x < 0.0 || e.x > 1.0 || e.y < 0.0 || e.y > 1.0) return vec4(0.0);
  vec4 a = texture2D(atlas, vec2(e.x, (m.x + e.y) / uVariants));
  vec4 b = texture2D(atlas, vec2(e.x, (m.y + e.y) / uVariants));
  return mix(a, b, m.z);
}

void main() {
  vec2 p = (vUv - uFrame.xy) / uFrame.zw;

  // Whole body: little hop + squash anchored at the feet.
  vec2 frameP = p;

  // Flip: lift, tuck, and rotate around the body center (inverted order).
  vec2 flipCenter = vec2(0.5, 0.58);
  p.y += uFlip.y;
  p = rot(p, flipCenter, -uFlip.x);
  p = flipCenter + (p - flipCenter) / uFlip.z;

  p.y += uLift;
  p = vec2(0.5, 1.0) + (p - vec2(0.5, 1.0)) / uSquash;

  // Breathing: stretch up from the bottom edge, shoulders widen slightly.
  float body = smoothstep(0.62, 0.95, p.y);
  p.y = 1.0 - (1.0 - p.y) / (1.0 + uBreath);
  p.x = 0.5 + (p.x - 0.5) / (1.0 + uBreath * 0.7 * body);

  // Head: rotate around the neck and shift, blending smoothly into the body.
  float head = 1.0 - smoothstep(0.64, 0.86, p.y);
  p = mix(p, rot(p, vec2(0.47, 0.78), -uHeadRot), head);
  p -= uHeadShift * head;

  // Facial features drift a bit more than the head for a subtle 3D look.
  float face = 1.0 - smoothstep(0.45, 1.0, length((p - vec2(0.46, 0.56)) / vec2(0.25, 0.2)));
  p -= uFaceShift * face;

  // Long side hair sways more toward the tips, pinned at the shoulders.
  float hl = smoothstep(0.32, 0.12, p.x) * smoothstep(0.36, 0.6, p.y) * (1.0 - smoothstep(0.78, 0.88, p.y));
  float hr = smoothstep(0.72, 0.9, p.x) * smoothstep(0.46, 0.7, p.y) * (1.0 - smoothstep(0.86, 0.97, p.y));
  p.x -= uHair.x * hl * smoothstep(0.36, 0.8, p.y);
  p.x -= uHair.y * hr * smoothstep(0.46, 0.92, p.y);

  // Ahoge: rotate around its root, strongest at the tip.
  float ah = clamp((0.15 - p.y) / 0.13, 0.0, 1.0) * exp(-pow((p.x - 0.47) / 0.1, 2.0));
  p = mix(p, rot(p, vec2(0.5, 0.15), -uAhoge), ah);

  // Clip left/right/top; extend the bottom row while grounded so the crop
  // line never shows. While airborne, fade on the body instead.
  float inside = step(0.0, p.x) * step(p.x, 1.0) * step(0.0, p.y);
  inside *= mix(1.0, step(p.y, 1.0), uFlip.w);
  vec4 c = texture2D(uBase, vec2(p.x, min(p.y, 0.998))) * inside;

  vec4 eyes = feature(uEyes, uEyesBox, uEyesMix, p);
  c = c * (1.0 - eyes.a) + eyes;
  vec4 mouth = feature(uMouth, uMouthBox, uMouthMix, p);
  c = c * (1.0 - mouth.a) + mouth;

  // Decals: the hanging badge swings around its strap; sleeve art follows
  // the garment shading so it reads as printed on the fabric.
  vec2 bd = p - uBadge.xy;
  bool onBadge = abs(bd.x) < uBadge.z && bd.y > -0.01 && bd.y < uBadge.w;
  vec2 q = onBadge ? rot(p, uBadge.xy, -uBadgeRot) : p;
  vec4 decal = texture2D(uDecals, q);
  float luma = dot(c.rgb, vec3(0.299, 0.587, 0.114)) / max(c.a, 0.001);
  float shade = onBadge ? 1.0 : clamp(luma / 0.9, 0.55, 1.0) * c.a;
  c = c * (1.0 - decal.a * (onBadge ? 1.0 : c.a)) + decal * shade;

  float fadeFrame = 1.0 - smoothstep(0.945, 1.0, frameP.y);
  float fadeBody = 1.0 - smoothstep(0.9, 1.0, p.y);
  c *= mix(fadeFrame, fadeBody, uFlip.w);
  gl_FragColor = c;
}`;

/** BigBanana branding decals, drawn in the same 512×512 space as the base art. */
const DECALS_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <g transform="translate(142 458) rotate(-9)">
    <text x="0" y="10" text-anchor="middle" font-family="'Arial Rounded MT Bold','Trebuchet MS','Segoe UI',sans-serif" font-weight="800" font-size="30" letter-spacing="-0.8" fill="#f08a24">BigBanana</text>
  </g>
  <path d="M238 386V400" stroke="#1d1612" stroke-width="3" stroke-linecap="round"/>
  <rect x="232" y="396" width="12" height="7" rx="2" fill="#3a2f28" stroke="#1d1612" stroke-width="1.5"/>
  <rect x="214" y="401" width="48" height="48" rx="10" fill="#f08a24" stroke="#1d1612" stroke-width="2.5"/>
  <rect x="218" y="405" width="40" height="40" rx="7" fill="none" stroke="#ffd7ad" stroke-opacity="0.55" stroke-width="1.5"/>
  <text x="238" y="432" text-anchor="middle" font-family="'Arial Rounded MT Bold','Trebuchet MS','Segoe UI',sans-serif" font-weight="800" font-size="22" fill="#ffffff">BB</text>
</svg>`;

const DECALS_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(DECALS_SVG)}`;

class Spring {
  value: number;
  velocity = 0;
  constructor(value: number, private readonly stiffness: number, private readonly damping: number) {
    this.value = value;
  }
  step(target: number, dt: number) {
    const force = (target - this.value) * this.stiffness - this.velocity * this.damping;
    this.velocity += force * dt;
    this.value += this.velocity * dt;
    return this.value;
  }
  snap(value: number) {
    this.value = value;
    this.velocity = 0;
  }
}

class Smoother {
  from: number;
  to: number;
  t = 1;
  constructor(value: number) {
    this.from = value;
    this.to = value;
  }
  set(target: number) {
    if (target === this.to) return;
    this.from = this.t < 0.5 ? this.from : this.to;
    this.to = target;
    this.t = 0;
  }
  step(dt: number, duration: number) {
    this.t = Math.min(1, this.t + dt / duration);
  }
  snap(value: number) {
    this.from = value;
    this.to = value;
    this.t = 1;
  }
  get mix() {
    const t = this.t;
    return t * t * (3 - 2 * t);
  }
}

function compileShader(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('drama-assistant: createShader failed');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`drama-assistant: ${gl.getShaderInfoLog(shader)}`);
  }
  return shader;
}

function createTexture(
  gl: WebGLRenderingContext,
  unit: number,
  image: HTMLImageElement,
  mipmap: boolean,
) {
  const texture = gl.createTexture();
  if (!texture) throw new Error('drama-assistant: createTexture failed');
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  if (mipmap) {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  } else {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }
  return texture;
}

function normalizedBox(box: readonly [number, number, number, number]) {
  return [box[0] / SIZE, box[1] / SIZE, box[2] / SIZE, box[3] / SIZE] as const;
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`drama-assistant: failed to load ${src}`));
    image.src = src;
  });
}

let texturesPromise: Promise<DramaAssistantTextures> | null = null;

export function loadDramaAssistantTextures() {
  if (!texturesPromise) {
    texturesPromise = Promise.all([
      loadImage(baseUrl),
      loadImage(eyesUrl),
      loadImage(mouthUrl),
      loadImage(DECALS_URL),
    ]).then(([base, eyes, mouth, decals]) => ({ base, eyes, mouth, decals }));
    texturesPromise.catch(() => {
      texturesPromise = null;
    });
  }
  return texturesPromise;
}

const UNIFORM_NAMES = [
  'uBase', 'uEyes', 'uMouth', 'uEyesBox', 'uMouthBox', 'uVariants', 'uEyesMix', 'uMouthMix',
  'uFrame', 'uHeadRot', 'uHeadShift', 'uFaceShift', 'uBreath', 'uHair', 'uAhoge', 'uSquash',
  'uLift', 'uDecals', 'uBadge', 'uBadgeRot', 'uFlip',
] as const;

/**
 * WebGL renderer for the assistant mascot. It warps the 512×512 illustration
 * with the same breathing / head-tilt / hair / ahoge / blink / flip rig as the
 * reference widget, and composites the eyes, mouth and BigBanana decals.
 */
export class DramaAssistantRenderer {
  private readonly gl: WebGLRenderingContext;
  private readonly canvas: HTMLCanvasElement;
  private readonly uniforms: Record<string, WebGLUniformLocation | null> = {};
  private readonly textures: WebGLTexture[] = [];
  private frame = 0;
  private last = 0;
  private visible = true;
  private time = Math.random() * 10;
  private input: DramaAssistantInput = {
    expression: 'idle',
    look: { x: 0, y: 0 },
    talking: false,
    reduced: false,
  };
  private readonly lookX = new Spring(0, 40, 12);
  private readonly lookY = new Spring(0, 40, 12);
  private readonly tilt = new Spring(0, 55, 11);
  private readonly shiftY = new Spring(0, 50, 12);
  private readonly hairL = new Spring(0, 34, 3.2);
  private readonly hairR = new Spring(0, 30, 3);
  private readonly ahoge = new Spring(0, 140, 5);
  private readonly squash = new Spring(0, 320, 13);
  private readonly lift = new Spring(0, 160, 9);
  private readonly badge = new Spring(0, 22, 1.6);
  private flipStart = -1;
  private flipPose = { angle: 0, lift: 0, scale: 1, on: 0 };
  private readonly eyes = new Smoother(0);
  private readonly mouth = new Smoother(0);
  private nextBlink = 2.5;
  private blinkUntil = -1;
  private nextMouth = 0;
  private lastExpression: DramaAssistantMood = 'idle';
  private prevTilt = 0;

  constructor(canvas: HTMLCanvasElement, textures: DramaAssistantTextures) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      powerPreference: 'low-power',
    }) as WebGLRenderingContext | null;
    if (!gl) throw new Error('drama-assistant: WebGL unavailable');
    this.gl = gl;

    const program = gl.createProgram();
    if (!program) throw new Error('drama-assistant: createProgram failed');
    gl.attachShader(program, compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(program, compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`drama-assistant: ${gl.getProgramInfoLog(program)}`);
    }
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    for (const name of UNIFORM_NAMES) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    this.textures = [
      createTexture(gl, 0, textures.base, true),
      createTexture(gl, 1, textures.eyes, false),
      createTexture(gl, 2, textures.mouth, false),
      createTexture(gl, 3, textures.decals, true),
    ];
    gl.uniform1i(this.uniforms.uBase, 0);
    gl.uniform1i(this.uniforms.uEyes, 1);
    gl.uniform1i(this.uniforms.uMouth, 2);
    gl.uniform1i(this.uniforms.uDecals, 3);
    gl.uniform4f(
      this.uniforms.uBadge,
      BADGE.x / SIZE,
      BADGE.y / SIZE,
      BADGE.halfWidth / SIZE,
      BADGE.length / SIZE,
    );
    gl.uniform4fv(this.uniforms.uEyesBox, normalizedBox(EYES_BOX));
    gl.uniform4fv(this.uniforms.uMouthBox, normalizedBox(MOUTH_BOX));
    gl.uniform1f(this.uniforms.uVariants, VARIANTS);
    gl.clearColor(0, 0, 0, 0);
  }

  update(input: DramaAssistantInput) {
    this.input = input;
    if (input.reduced) {
      this.stop();
      this.drawStatic();
    } else if (this.visible) {
      this.start();
    }
  }

  setVisible(visible: boolean) {
    this.visible = visible;
    if (visible) {
      if (!this.input.reduced) this.start();
    } else {
      this.stop();
    }
  }

  poke() {
    if (this.input.reduced) return;
    this.squash.velocity += 2.6;
    this.badge.velocity += 1.8 * (Math.random() < 0.5 ? -1 : 1);
    this.ahoge.velocity += 3.2 * (Math.random() < 0.5 ? -1 : 1);
    this.hairL.velocity -= 0.35;
    this.hairR.velocity += 0.35;
    this.lift.velocity -= 0.3;
  }

  flip() {
    if (this.input.reduced || this.flipStart >= 0) return;
    this.flipStart = this.time;
    this.squash.velocity += 3;
    this.ahoge.velocity += 2;
  }

  start() {
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  stop() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  destroy() {
    this.stop();
    const gl = this.gl;
    for (const texture of this.textures) gl.deleteTexture(texture);
    this.textures.length = 0;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const dt = Math.min(1 / 30, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (!this.canvas.clientWidth) return;
    this.simulate(dt);
    this.draw();
  };

  private simulate(dt: number) {
    const { expression, look, talking } = this.input;
    const mood = MOODS[expression];
    const time = (this.time += dt);

    if (expression !== this.lastExpression) {
      if (expression === 'happy') this.lift.velocity += 0.9;
      if (expression === 'surprised') {
        this.lift.velocity += 0.6;
        this.ahoge.velocity += 2.4;
      }
      this.lastExpression = expression;
    }
    this.stepFlip(time);

    const flipping = this.flipStart >= 0;
    const lookTargetX = Math.max(
      -1,
      Math.min(1, look.x * mood.follow + mood.gaze.x * (1 - Math.min(1, mood.follow))),
    );
    const lookTargetY = Math.max(
      -1,
      Math.min(1, look.y * mood.follow + mood.gaze.y * (1 - Math.min(1, mood.follow))),
    );
    this.lookX.step(lookTargetX, dt);
    this.lookY.step(lookTargetY, dt);

    let tiltNoise = Math.sin(time * 0.83) * 0.018 + Math.sin(time * 1.37 + 1.1) * 0.01;
    if (expression === 'happy') tiltNoise += Math.sin(time * 7) * 0.035;
    if (expression === 'sleepy') tiltNoise = Math.sin(time * 0.6) * 0.03;
    const tilt = this.tilt.step(mood.tilt + this.lookX.value * 0.06 + tiltNoise, dt);
    const sleepyShift = expression === 'sleepy' ? (Math.sin(time * 0.9) * 0.5 + 0.5) * 0.012 : 0;
    this.shiftY.step(mood.shiftY + sleepyShift, dt);
    const tiltVelocity = (tilt - this.prevTilt) / Math.max(dt, 1e-4);
    this.prevTilt = tilt;

    const hairNoise = Math.sin(time * 1.21) * 0.004 + Math.sin(time * 2.3 + 0.7) * 0.002;
    this.hairL.step(tilt * 0.22 - tiltVelocity * 0.01 + hairNoise, dt);
    this.hairR.step(tilt * 0.18 - tiltVelocity * 0.008 + hairNoise * 0.8, dt);
    this.ahoge.step(tilt * 1.4 + Math.sin(time * 2.1) * 0.05 - tiltVelocity * 0.05, dt);
    this.squash.step(0, dt);
    this.lift.step(0, dt);
    this.badge.step(-this.lift.velocity * 0.12 - tiltVelocity * 0.02 + Math.sin(time * 1.7) * 0.025, dt);

    if (mood.blink && !talking && time >= this.nextBlink) {
      this.blinkUntil = time + 0.11;
      this.nextBlink = time + (Math.random() < 0.18 ? 0.28 : 2.2 + Math.random() * 3.8);
    }
    const blinking = mood.blink && !flipping && time < this.blinkUntil;
    const pose = EXPRESSIONS[flipping ? (this.flipPose.on > 0 ? 'happy' : 'surprised') : expression];
    this.eyes.set(blinking ? 1 : pose.eyes);
    this.eyes.step(dt, blinking || this.eyes.from === 1 ? 0.045 : 0.16);

    if (talking && !flipping) {
      if (time >= this.nextMouth) {
        let next = this.mouth.to;
        while (next === this.mouth.to) {
          next = MOUTH_CYCLE[Math.floor(Math.random() * MOUTH_CYCLE.length)];
        }
        this.mouth.set(next);
        this.nextMouth = time + 0.08 + Math.random() * 0.08;
      }
      this.mouth.step(dt, 0.05);
    } else {
      this.mouth.set(pose.mouth);
      this.mouth.step(dt, 0.14);
    }
  }

  private stepFlip(time: number) {
    if (this.flipStart < 0) {
      this.flipPose = { angle: 0, lift: 0, scale: 1, on: 0 };
      return;
    }
    const progress = (time - this.flipStart) / FLIP_DURATION;
    if (progress >= 1) {
      this.flipStart = -1;
      this.flipPose = { angle: 0, lift: 0, scale: 1, on: 0 };
      this.squash.velocity += 3.6;
      this.ahoge.velocity -= 3;
      this.badge.velocity += 2.4;
      this.hairL.velocity += 0.5;
      this.hairR.velocity -= 0.5;
      return;
    }
    const t = Math.min(1, Math.max(0, (progress - FLIP_TAKEOFF) / FLIP_LAND));
    const sine = Math.sin(Math.PI * t);
    const eased = t * t * (3 - 2 * t);
    this.flipPose = {
      angle: -Math.PI * 2 * eased,
      lift: FLIP_LIFT * sine,
      scale: 1 - 0.28 * sine,
      on: t > 0 && t < 1 ? 1 : 0,
    };
  }

  private drawStatic() {
    this.flipStart = -1;
    this.flipPose = { angle: 0, lift: 0, scale: 1, on: 0 };
    const pose = EXPRESSIONS[this.input.expression];
    this.lookX.snap(0);
    this.lookY.snap(0);
    this.tilt.snap(MOODS[this.input.expression].tilt);
    this.shiftY.snap(MOODS[this.input.expression].shiftY);
    for (const spring of [this.hairL, this.hairR, this.ahoge, this.squash, this.lift, this.badge]) {
      spring.snap(0);
    }
    this.eyes.snap(pose.eyes);
    this.mouth.snap(pose.mouth);
    this.draw();
  }

  private draw() {
    const { gl, canvas, uniforms } = this;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(canvas.clientWidth * scale);
    const height = Math.round(canvas.clientHeight * scale);
    if (!width || !height) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const frameWidth = FRAME;
    const frameHeight = (FRAME * width) / height;
    gl.uniform4f(uniforms.uFrame, (1 - frameWidth) / 2, 1 - frameHeight, frameWidth, frameHeight);

    const breath = this.input.reduced
      ? 0
      : (Math.sin((this.time * Math.PI * 2) / 3.6) * 0.5 + 0.5) *
        (this.input.expression === 'sleepy' ? 0.016 : 0.009);
    gl.uniform1f(uniforms.uBreath, breath);
    gl.uniform1f(uniforms.uHeadRot, this.tilt.value);
    gl.uniform2f(uniforms.uHeadShift, this.lookX.value * 0.012, this.lookY.value * 0.008 + this.shiftY.value);
    gl.uniform2f(uniforms.uFaceShift, this.lookX.value * 0.014, this.lookY.value * 0.01);
    gl.uniform2f(uniforms.uHair, this.hairL.value, this.hairR.value);
    gl.uniform1f(uniforms.uAhoge, this.ahoge.value);
    const squash = this.squash.value * 0.06;
    gl.uniform2f(uniforms.uSquash, 1 + squash, 1 - squash);
    gl.uniform1f(uniforms.uLift, this.lift.value * 0.04);
    gl.uniform4f(
      uniforms.uFlip,
      this.flipPose.angle,
      this.flipPose.lift,
      this.flipPose.scale,
      this.flipPose.on,
    );
    gl.uniform1f(uniforms.uBadgeRot, Math.max(-0.35, Math.min(0.35, this.badge.value)));
    gl.uniform3f(uniforms.uEyesMix, this.eyes.from, this.eyes.to, this.eyes.mix);
    gl.uniform3f(uniforms.uMouthMix, this.mouth.from, this.mouth.to, this.mouth.mix);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
