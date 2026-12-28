import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import type { SignalMode } from './signalMath';

export interface SignalFrame {
  timeSec: number;
  quality: number;
  distanceRatio: number;
  obstruction: number;
  linkLost: boolean;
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
    varying vec2 vUv;
    void main() {
      gl_FragColor = texture2D(tDiffuse, vUv);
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
    uniforms.uTime.value = frame.timeSec;
    uniforms.uLost.value = frame.linkLost ? 1 : 0;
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
