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
}

export function shaderUniforms(frame: SignalFrame): SignalUniformValues {
  const input = {
    quality: frame.quality,
    distanceRatio: frame.distanceRatio,
    obstruction: frame.obstruction,
    linkLost: frame.linkLost
  };
  const visual = signalVisualState(input, 'digital');
  return {
    uTime: frame.timeSec,
    uDegradation: signalDegradation(input),
    uPulse: pulseAt(frame.timeSec, 1337),
    uNoise: frame.linkLost ? 1 : visual.noise,
    uDropout: frame.linkLost ? 1 : visual.dropout,
    uLost: frame.linkLost ? 1 : 0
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
    varying vec2 vUv;

    float signalHash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 color = base.rgb;
      float frame = floor(uTime * 24.0);
      float grain = signalHash(gl_FragCoord.xy + vec2(frame * 13.1, frame * 7.7));
      if (uLost > 0.5) {
        float speckle = step(0.992, signalHash(gl_FragCoord.xy + vec2(frame * 31.0, frame * 17.0)));
        color = vec3(speckle * 0.9);
      } else {
        float grainStrength = uNoise * 0.55 + uDegradation * 0.15;
        color += vec3((grain - 0.5) * grainStrength);
        float sliceRow = floor(vUv.y * 90.0);
        float sliceHash = signalHash(vec2(sliceRow, frame * 1.73));
        float sliceThreshold = 0.995 - uPulse * 0.4 - uDropout * 0.04;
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
  }

  getMode(): SignalMode {
    return this.mode;
  }

  setSize(cssWidth: number, cssHeight: number, pixelRatio: number): void {
    this.cssWidth = Math.max(1, cssWidth);
    this.cssHeight = Math.max(1, cssHeight);
    this.pixelRatio = Math.max(0.1, pixelRatio);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(this.cssWidth, this.cssHeight);
  }

  render(
    scene: THREE.Scene,
    camera: THREE.Camera,
    frame: SignalFrame
  ): void {
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    const uniforms = this.signalPass.uniforms;
    const values = shaderUniforms(frame);
    uniforms.uTime.value = values.uTime;
    uniforms.uDegradation.value = values.uDegradation;
    uniforms.uPulse.value = values.uPulse;
    uniforms.uNoise.value = values.uNoise;
    uniforms.uDropout.value = values.uDropout;
    uniforms.uLost.value = values.uLost;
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
