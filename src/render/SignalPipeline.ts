import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import {
  pulseAt,
  signalDegradation,
  signalVisualState,
  type SignalMode
} from './signalMath';

export interface SignalFrame {
  timeSec: number;
  quality: number;
  distanceRatio: number;
  obstruction: number;
  linkLost: boolean;
}

export interface SignalUniformValues {
  uTime: number;
  uDegradation: number;
  uPulse: number;
  uNoise: number;
  uDropout: number;
  uLost: number;
  uNtsc: number;
  uScanline: number;
  uChroma: number;
}

export function ntscTargetSize(
  cssWidth: number,
  cssHeight: number,
  pixelRatio: number,
  targetScale = 1
): { width: number; height: number } {
  const ratio = Math.max(0.1, pixelRatio);
  const scale = Number.isFinite(targetScale) ? Math.max(0.1, targetScale) : 1;
  const halfW = Math.max(1, cssWidth) * ratio * 0.5 * scale;
  const halfH = Math.max(1, cssHeight) * ratio * 0.5 * scale;
  return {
    width: Math.max(Math.round(320 * scale), Math.round(halfW)),
    height: Math.max(Math.round(180 * scale), Math.round(halfH))
  };
}

export function shaderUniforms(frame: SignalFrame, mode: SignalMode = 'digital'): SignalUniformValues {
  const input = {
    quality: frame.quality,
    distanceRatio: frame.distanceRatio,
    obstruction: frame.obstruction,
    linkLost: frame.linkLost
  };
  const visual = signalVisualState(input, mode);
  const degree = signalDegradation(input);
  const pulseGate = Math.max(0, Math.min(1, (degree - 0.08) / 0.47));
  return {
    uTime: frame.timeSec,
    uDegradation: degree,
    uPulse: pulseAt(frame.timeSec, 1337) * pulseGate,
    uNoise: frame.linkLost ? 1 : visual.noise,
    uDropout: frame.linkLost ? 1 : visual.dropout,
    uLost: frame.linkLost ? 1 : 0,
    uNtsc: mode === 'ntsc' ? 1 : 0,
    uScanline: visual.scanline,
    uChroma: visual.chroma
  };
}

const SignalShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uDegradation: { value: 0 },
    uPulse: { value: 0 },
    uNoise: { value: 0 },
    uDropout: { value: 0 },
    uLost: { value: 0 },
    uNtsc: { value: 0 },
    uScanline: { value: 0 },
    uChroma: { value: 0 }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uDegradation;
    uniform float uPulse;
    uniform float uNoise;
    uniform float uDropout;
    uniform float uLost;
    uniform float uNtsc;
    uniform float uScanline;
    uniform float uChroma;
    varying vec2 vUv;

    float signalHash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    void main() {
      float frame = floor(uTime * 24.0);
      float severity = smoothstep(0.08, 0.55, uDegradation);
      if (uNtsc > 0.5) {
        if (uLost > 0.5) {
          vec2 cell = floor(gl_FragCoord.xy * 0.5);
          vec3 staticNoise = vec3(
            signalHash(cell + vec2(frame * 3.1, 0.0)),
            signalHash(cell + vec2(0.0, frame * 4.7)),
            signalHash(cell + vec2(frame * 5.3, frame * 7.1))
          );
          gl_FragColor = vec4(staticNoise, 1.0);
          return;
        }
        float wobble = sin(vUv.y * 34.0 + uTime * 3.0) * 0.004 + sin(uTime * 1.3) * 0.002;
        vec2 uv = vec2(vUv.x + wobble, vUv.y);
        float bleed = (0.003 + uChroma * 0.012) * (0.6 + vUv.y * 0.9);
        float r = texture2D(tDiffuse, uv + vec2(bleed, 0.0)).r;
        float g = texture2D(tDiffuse, uv).g;
        float b = texture2D(tDiffuse, uv - vec2(bleed, 0.0)).b;
        vec3 color = vec3(r, g, b);
        float interlace = mod(floor(gl_FragCoord.y), 2.0) < 0.5 ? 0.95 : 1.04;
        color *= interlace;
        float crawl = sin(vUv.x * 420.0 + uTime * 24.0) * sin(vUv.y * 260.0 - uTime * 18.0);
        color += crawl * 0.035 * uChroma;
        float scan = 0.5 + 0.5 * sin(vUv.y * 900.0 + uTime * 6.0);
        color *= 1.0 - uScanline * scan * 0.55;
        float roll = fract(vUv.y - uTime * 0.15);
        color *= 1.0 - smoothstep(0.94, 1.0, roll) * 0.35;
        float row = floor(vUv.y * 120.0);
        float burst = step(1.0 - 0.22 * uDropout * severity, signalHash(vec2(row, frame)));
        vec3 burstNoise = vec3(
          signalHash(gl_FragCoord.xy + vec2(frame * 3.1, row)),
          signalHash(gl_FragCoord.xy + vec2(row, frame * 4.3)),
          signalHash(gl_FragCoord.xy + vec2(frame * 5.7, row * 2.0))
        );
        color = mix(color, burstNoise, burst * (0.2 + 0.55 * uDropout * severity));
        color += (signalHash(gl_FragCoord.xy + vec2(frame * 13.1, frame * 7.7)) - 0.5) * uNoise * 0.35;
        gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
        return;
      }
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 color = base.rgb;
      float grain = signalHash(gl_FragCoord.xy + vec2(frame * 13.1, frame * 7.7));
      if (uLost > 0.5) {
        float speckle = step(0.992, signalHash(gl_FragCoord.xy + vec2(frame * 31.0, frame * 17.0)));
        color = vec3(speckle * 0.9);
      } else {
        float grainStrength = uNoise * 0.55 + uDegradation * 0.15;
        color += vec3((grain - 0.5) * grainStrength);
        float sliceRow = floor(vUv.y * 90.0);
        float sliceHash = signalHash(vec2(sliceRow, frame * 1.73));
        float sliceThreshold = 1.0 - (uPulse * 0.4 + uDropout * 0.04) * severity;
        float slice = step(sliceThreshold, sliceHash);
        float blockHash = signalHash(vec2(floor(vUv.x * 24.0), sliceRow + frame * 5.0));
        color = mix(color, vec3(blockHash), slice * (0.25 + 0.65 * max(uPulse, uDropout)));
      }
      gl_FragColor = vec4(clamp(color, 0.0, 1.0), base.a);
    }
  `
};

export class SignalPipeline {
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly outputPass: OutputPass;
  private readonly signalPass: ShaderPass;
  private mode: SignalMode = 'digital';
  private cssWidth = 1;
  private cssHeight = 1;
  private pixelRatio = 1;
  private targetScale = 1;

  constructor(renderer: THREE.WebGLRenderer) {
    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
    this.outputPass = new OutputPass();
    this.signalPass = new ShaderPass(SignalShader);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.outputPass);
    this.composer.addPass(this.signalPass);
  }

  setMode(mode: SignalMode): void {
    this.mode = mode;
    this.signalPass.uniforms.uNtsc.value = mode === 'ntsc' ? 1 : 0;
    this.applyComposerSize();
  }

  getMode(): SignalMode {
    return this.mode;
  }

  setSize(cssWidth: number, cssHeight: number, pixelRatio: number): void {
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    this.pixelRatio = Math.max(0.1, pixelRatio);
    this.applyComposerSize();
  }

  setTargetScale(scale: number): void {
    this.targetScale = Number.isFinite(scale) ? Math.max(0.1, scale) : 1;
    this.applyComposerSize();
  }

  private applyComposerSize(): void {
    if (this.mode === 'ntsc') {
      const target = ntscTargetSize(this.cssWidth, this.cssHeight, this.pixelRatio, this.targetScale);
      this.composer.setPixelRatio(1);
      this.composer.setSize(target.width, target.height);
    } else {
      this.composer.setPixelRatio(this.pixelRatio);
      this.composer.setSize(this.cssWidth, this.cssHeight);
    }
  }

  render(
    scene: THREE.Scene,
    camera: THREE.Camera,
    frame: SignalFrame
  ): void {
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    const uniforms = this.signalPass.uniforms;
    const values = shaderUniforms(frame, this.mode);
    uniforms.uTime.value = values.uTime;
    uniforms.uDegradation.value = values.uDegradation;
    uniforms.uPulse.value = values.uPulse;
    uniforms.uNoise.value = values.uNoise;
    uniforms.uDropout.value = values.uDropout;
    uniforms.uLost.value = values.uLost;
    uniforms.uNtsc.value = values.uNtsc;
    uniforms.uScanline.value = values.uScanline;
    uniforms.uChroma.value = values.uChroma;
    this.signalPass.enabled = true;
    this.composer.render();
  }

  dispose(): void {
    this.signalPass.dispose();
    this.outputPass.dispose();
    this.renderPass.dispose();
    this.composer.dispose();
  }
}
