import * as THREE from 'three';
import type {
  CameraMode,
  FlightMode,
  FlightTuning,
  LessonId,
  MapId,
  RadioProfile,
  RecordEntry,
  Settings,
  TrackDef
} from '../data/schemas';
import { QUALITY_PRESETS } from '../data/schemas';
import { LIMITS, MAP_BOUNDS } from '../data/constants';
import { getMapDef } from '../content/maps';
import { SignalPipeline } from '../render/SignalPipeline';
import { gateApertureCenterY } from '../content/gates';
import {
  AIRCRAFT_LIST,
  getAircraftSpec,
  type AircraftId,
  type AircraftSpec
} from '../content/aircraft';
import { aircraftSwapRejection } from './aircraftRules';
import { FIXED_DT, MAX_STEPS_PER_FRAME } from '../sim/flight';
import type { SimInput } from '../sim/aircraft';
import { Run, type RaceResult, type RunKind } from './Run';
import { getLesson } from '../content/lessons';
import type { LessonHudState } from './LessonRuntime';
import { Hud, formatTime, type HudStickDisplay } from './Hud';
import { AudioEngine } from '../audio/AudioEngine';
import {
  ArmEdgeDetector,
  BooleanEdgeDetector,
  RadioTracker,
  applyProfileToSticks,
  armActive,
  modeAxisActive,
  modeButtonPressed,
  nextFlightMode,
  type GamepadLike,
  type RadioTrackerUpdate
} from '../input/RadioProfile';
import { KeyboardController, isEditableTarget } from '../input/Keyboard';
import { CameraRig, nextCameraMode } from '../render/CameraRig';
import { MapVisual, RingVisuals, TrackVisuals, makePadMesh } from '../render/MapScene';
import { createAircraftVisual, type AircraftVisual } from '../render/aircraftModels';
import { RunCollisionWorld, initRapier } from '../render/physics';

export interface FlightRequest {
  kind: RunKind;
  mapId: MapId;
  track?: TrackDef;
  lessonId?: LessonId;
}

export type PauseReason = 'manual' | 'blur' | 'hidden' | 'disconnect' | 'settings' | 'webgl';

export interface GameCallbacks {
  onReady?: () => void;
  onFatal?: (message: string, kind: 'wasm' | 'webgl' | 'context-lost') => void;
  onPauseChange?: (paused: boolean, reason: PauseReason | null) => void;
  onRaceFinished?: (result: RaceResult) => void;
  onCameraModeChange?: (mode: CameraMode) => void;
  onRequestSettings?: () => void;
  onLessonComplete?: (lessonId: LessonId, info: { timeMs: number; lapMs?: number }) => void;
  onAircraftChange?: (id: AircraftId) => void;
  onExitToMenu?: () => void;
}

export interface GameOptions {
  container: HTMLElement;
  request: FlightRequest;
  settings: Settings;
  profiles: RadioProfile[];
  records: Record<string, RecordEntry>;
  aircraft: AircraftSpec;
  callbacks?: GameCallbacks;
}

function copyTuning(settings: Settings): FlightTuning {
  const f = settings.flight;
  return {
    rollPitchRate: f.rollPitchRate,
    yawRate: f.yawRate,
    superRate: f.superRate,
    expo: f.expo,
    deadband: f.deadband
  };
}

function shadowMapSizeFor(quality: string): number {
  return QUALITY_PRESETS[quality as keyof typeof QUALITY_PRESETS]?.shadowMapSize ?? 2048;
}

export class Game {
  private readonly container: HTMLElement;
  private readonly request: FlightRequest;
  private readonly callbacks: GameCallbacks;
  private droneSpec: AircraftSpec;
  private settings: Settings;
  private profiles: RadioProfile[];
  private records: Record<string, RecordEntry>;

  private ready = false;
  private disposed = false;
  private paused = false;
  private pauseReason: PauseReason | null = null;
  private resultFrozen = false;
  private contextLost = false;

  private renderer: THREE.WebGLRenderer | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private scene!: THREE.Scene;
  private mapVisual!: MapVisual;
  private trackVisuals: TrackVisuals | null = null;
  private ringVisuals: RingVisuals | null = null;
  private routeIds: string[] = [];
  private lessonDone = false;
  private lessonPanelBuilt = false;
  private lessonTimerEl: HTMLElement | null = null;
  private lessonChecksEls: { li: HTMLLIElement; marker: HTMLSpanElement; label: HTMLSpanElement }[] = [];
  private lessonProgressWrap: HTMLElement | null = null;
  private lessonProgressFill: HTMLElement | null = null;
  private lessonProgressLabel: HTMLElement | null = null;
  private lessonExtraEl: HTMLElement | null = null;
  private lessonCompleteEl: HTMLElement | null = null;
  private lessonLastKey = '';
  private customPad: THREE.Mesh | null = null;
  private drone!: AircraftVisual;
  private cameraRig!: CameraRig;
  private collisionWorld!: RunCollisionWorld;
  private run!: Run;
  private hud!: Hud;
  private audio = new AudioEngine();

  private keyboard = new KeyboardController();
  private radio = new RadioTracker();
  private armEdge = new ArmEdgeDetector();
  private modeButtonEdge = new BooleanEdgeDetector();
  private radioProfile: RadioProfile | null = null;
  private profileKey: string | null = null;
  private entryInitialized = false;
  private flightMode: FlightMode = 'angle';
  private activeTuning!: FlightTuning;
  private lastStickDisplay: HudStickDisplay = {
    throttle: 0,
    roll: 0,
    pitch: 0,
    yaw: 0,
    source: 'keyboard'
  };
  private frameInput: SimInput = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };
  private currentRadioUpdate: RadioTrackerUpdate | null = null;

  private prevPos = new THREE.Vector3();
  private currPos = new THREE.Vector3();
  private prevQuat = new THREE.Quaternion();
  private currQuat = new THREE.Quaternion();
  private renderPos = new THREE.Vector3();
  private renderQuat = new THREE.Quaternion();
  private camSnapPending = true;

  private accumulator = 0;
  private lastFrameMs = 0;
  private raf = 0;
  private lastSimSteps = 0;

  private lastRacePhase: string = 'ready';
  private lastCountdownCeil: number | null = null;

  private hintMessage = '';
  private hintUntil = -1;
  private lastGateStateKey = '';
  private lastHudThrottle = 0;

  private debugVisible = false;
  private debugTimer = 0;
  private fps = 60;
  private resizeObserver: ResizeObserver | null = null;
  private signalPipeline: SignalPipeline | null = null;

  private viewportWidth = 1280;
  private viewportHeight = 720;

  constructor(options: GameOptions) {
    this.container = options.container;
    this.request = options.request;
    this.callbacks = options.callbacks ?? {};
    this.settings = options.settings;
    this.profiles = options.profiles;
    this.records = options.records;
    this.droneSpec = options.aircraft;
    this.activeTuning = copyTuning(options.settings);
  }

  async init(): Promise<void> {
    try {
      await initRapier();
      if (this.disposed) return;
      this.createRenderer(this.settings.video.antialias);
      this.scene = new THREE.Scene();
      const qualityPreset = QUALITY_PRESETS[this.settings.video.quality];
      this.mapVisual = new MapVisual(this.scene, this.request.mapId, {
        shadows: this.settings.video.shadows,
        shadowMapSize: shadowMapSizeFor(this.settings.video.quality),
        maxAnisotropy: this.renderer?.capabilities.getMaxAnisotropy() ?? 4,
        textureSize: qualityPreset?.textureSize ?? 256,
        terrainDetailScale: qualityPreset?.terrainDetailScale ?? 1,
        cloudScale: qualityPreset?.cloudScale ?? 1,
        weatherParticleScale: qualityPreset?.weatherParticleScale ?? 1
      });
      this.createSignalPipeline();
      this.applyExposure();
      const map = getMapDef(this.request.mapId);
      let fallbackWingId: AircraftId | null = null;
      if (map.planeOnly && this.droneSpec.kind !== 'wing') {
        const wing = getAircraftSpec('tbs-chupito');
        this.droneSpec = wing;
        fallbackWingId = wing.id;
      }
      this.cameraRig = new CameraRig(16 / 9);
      this.cameraRig.mode = this.settings.camera.mode;
      this.collisionWorld = new RunCollisionWorld(this.request.mapId);

      const previousBest = this.request.track ? this.records[this.request.track.id] ?? null : null;
      this.run = new Run({
        kind: this.request.kind,
        mapId: this.request.mapId,
        track: this.request.track,
        lessonId: this.request.lessonId,
        previousBest,
        drone: this.droneSpec,
        environment: {
          wind: this.settings.weather.wind,
          turbulence: this.settings.weather.turbulence
        }
      });

      if (this.request.track) {
        this.routeIds = [...this.request.track.route];
        this.trackVisuals = new TrackVisuals(
          this.request.track.objects,
          this.request.track.route,
          true,
          this.mapVisual.materials
        );
        this.scene.add(this.trackVisuals.group);
        this.collisionWorld.addObjects(this.request.track.objects);
      }
      if (this.request.kind === 'school' && this.request.lessonId) {
        const lesson = getLesson(this.request.lessonId);
        this.routeIds = lesson.gates.map((g) => g.id);
        if (lesson.gates.length > 0) {
          this.trackVisuals = new TrackVisuals(
            lesson.gates,
            this.routeIds,
            true,
            this.mapVisual.materials
          );
          this.scene.add(this.trackVisuals.group);
          this.collisionWorld.addObjects(lesson.gates);
        }
        if (lesson.rings.length > 0) {
          this.ringVisuals = new RingVisuals(lesson.rings, this.mapVisual.materials);
          this.scene.add(this.ringVisuals.group);
        }
      }
      this.collisionWorld.commit();
      this.updateGateVisuals();
      this.run.setCollisionSweep((px, py, pz, nx, ny, nz, r) =>
        this.collisionWorld.sweepSphere(px, py, pz, nx, ny, nz, r)
      );
      if (fallbackWingId) {
        this.hintMessage = `Long-range maps require a fixed-wing aircraft — switched to ${this.droneSpec.name}`;
        this.hintUntil = this.run.simTime + 3.4;
        this.callbacks.onAircraftChange?.(fallbackWingId);
      }

      // Pad for non-default custom spawn points.
      if (
        Math.abs(this.run.spawn.x - map.spawn.x) > 0.01 ||
        Math.abs(this.run.spawn.z - map.spawn.z) > 0.01
      ) {
        this.customPad = makePadMesh(this.mapVisual.materials);
        const padGround = map.terrain ? map.terrain.heightAt(this.run.spawn.x, this.run.spawn.z) : 0;
        this.customPad.position.set(this.run.spawn.x, padGround + 0.03, this.run.spawn.z);
        this.scene.add(this.customPad);
      }

      this.drone = createAircraftVisual(this.droneSpec);
      this.scene.add(this.drone.group);
      this.hud = new Hud(this.container);
      this.applySignalMode();
      if (this.request.kind === 'school') {
        this.setupLessonPanel();
      }
      this.audio.setVolumes(this.settings.audio);
      this.cameraRig.configureEnvironment(this.run.spawn, map.bounds, map.render, map.terrain ?? null);
      this.cameraRig.mode = this.settings.camera.mode;
      this.mapVisual.setCameraMode(this.settings.camera.mode);

      this.flightMode = this.settings.flight.defaultMode;
      this.armEdge.reset(false);
      this.keyboard.setEnabled(true);
      this.keyboard.reset();
      this.syncRenderPoseToCurrent();

      this.attachListeners();
      this.handleResize();
      this.applyVideoSettings();
      this.audio.ensure();
      this.audio.unlock();

      this.renderFrame(0, 0);
      this.refreshHudAndPrompt(false);
      this.ready = true;
      this.lastFrameMs = performance.now();
      this.callbacks.onReady?.();
      this.raf = requestAnimationFrame(this.frame);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const kind = /rapier|wasm|webassembly/i.test(message) ? 'wasm' : 'webgl';
      this.callbacks.onFatal?.(
        kind === 'wasm'
          ? `Physics engine failed to initialize. ${message}`
          : `WebGL2 renderer could not start. ${message}`,
        kind
      );
    }
  }

  // -------------------------------------------------------------------------
  // Public controls (React shell)
  // -------------------------------------------------------------------------

  setSettings(settings: Settings): void {
    const prev = this.settings;
    this.settings = settings;
    if (!this.ready || this.disposed) return;
    this.audio.setVolumes(settings.audio);
    if (this.renderer) {
      this.renderer.shadowMap.enabled = settings.video.shadows;
      this.renderer.shadowMap.needsUpdate = true;
      this.applyVideoSettings();
      if (prev.video.antialias !== settings.video.antialias) {
        this.recreateRenderer();
      }
    }
    this.applySignalMode();
    this.signalPipeline?.setTargetScale(
      QUALITY_PRESETS[settings.video.quality]?.signalTargetScale ?? 1
    );
    if (prev.camera.mode !== settings.camera.mode) {
      this.camSnapPending = true;
      this.mapVisual?.setCameraMode(settings.camera.mode);
    }
    this.refreshHudAndPrompt(false);
  }

  setProfiles(profiles: RadioProfile[]): void {
    this.profiles = profiles;
  }

  setRecords(records: Record<string, RecordEntry>): void {
    this.records = records;
  }

  private aircraftRejection(spec: AircraftSpec): string | null {
    const map = getMapDef(this.request.mapId);
    const indoor = 'indoor' in map.render && map.render.indoor === true;
    return aircraftSwapRejection(spec, {
      kind: this.request.kind,
      gates: this.run?.gates ?? [],
      indoor,
      planeOnly: map.planeOnly === true
    });
  }

  /** Swap the active aircraft in flight, preserving flight and race state. */
  swapAircraft(id: string): boolean {
    if (!this.ready || !this.run || !this.drone) return false;
    const spec = getAircraftSpec(id);
    const rejection = this.aircraftRejection(spec);
    if (rejection) {
      this.showHint(rejection, 'warning');
      return false;
    }
    if (spec.id === this.droneSpec.id) return true;
    this.droneSpec = spec;
    this.run.swapAircraft(spec);
    const nextVisual = createAircraftVisual(spec);
    this.scene.remove(this.drone.group);
    this.drone.dispose();
    this.drone = nextVisual;
    this.scene.add(this.drone.group);
    this.syncRenderPoseToCurrent();
    this.drone.setPose(this.renderPos, this.renderQuat);
    this.drone.group.visible = this.settings.camera.mode !== 'fpv';
    this.camSnapPending = true;
    this.showHint(`Aircraft: ${spec.name}`, 'normal');
    this.refreshHudAndPrompt(false);
    this.callbacks.onAircraftChange?.(spec.id);
    return true;
  }

  private cycleAircraft(): void {
    if (!this.ready || !this.run) return;
    const allowed = AIRCRAFT_LIST.filter((spec) => this.aircraftRejection(spec) === null);
    if (allowed.length <= 1) return;
    const currentIndex = allowed.findIndex((spec) => spec.id === this.droneSpec.id);
    const next = allowed[(currentIndex + 1) % allowed.length];
    if (next) this.swapAircraft(next.id);
  }

  resumeFromPause(): void {
    if (!this.ready || !this.paused || this.resultFrozen || this.contextLost) return;
    this.paused = false;
    this.pauseReason = null;
    if (!this.run.armed) {
      // already disarmed on pause
    }
    this.lessonDone = false;
    this.run.safeReset('resume');
    this.activeTuning = copyTuning(this.settings);
    this.hintMessage = '';
    this.hintUntil = -1;
    this.accumulator = 0;
    this.syncRenderPoseToCurrent();
    this.camSnapPending = true;
    this.keyboard.setEnabled(true);
    this.keyboard.reset();
    this.resetEntryControls();
    this.lastGateStateKey = '';
    this.updateGateVisuals();
    this.callbacks.onPauseChange?.(false, null);
    this.refreshHudAndPrompt(false);
  }

  requestManualReset(): void {
    if (!this.ready || this.resultFrozen || this.contextLost) return;
    if (this.lessonDone) return;
    this.lessonDone = false;
    this.run.safeReset('manual');
    this.run.armed = false;
    this.activeTuning = copyTuning(this.settings);
    this.hintMessage = '';
    this.hintUntil = -1;
    this.accumulator = 0;
    this.syncRenderPoseToCurrent();
    this.camSnapPending = true;
    this.keyboard.reset();
    this.resetArmDetector();
    this.lastGateStateKey = '';
    this.updateGateVisuals();
    this.audio.update({ motorAverage: 0, throttle: 0, speed: 0, active: false }, true);
    this.refreshHudAndPrompt(false);
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get isReady(): boolean {
    return this.ready;
  }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.detachListeners();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.keyboard.setEnabled(false);
    this.audio.dispose();
    try {
      this.collisionWorld?.dispose();
    } catch {
      /* ignore */
    }
    this.signalPipeline?.dispose();
    this.signalPipeline = null;
    this.trackVisuals?.dispose();
    this.ringVisuals?.dispose();
    this.mapVisual?.dispose();
    this.drone?.dispose();
    if (this.customPad) {
      this.customPad.geometry.dispose();
    }
    if (this.renderer) {
      this.renderer.dispose();
    }
    this.canvas?.remove();
    this.hud?.destroy();
  }

  // -------------------------------------------------------------------------
  // Renderer / video
  // -------------------------------------------------------------------------

  private createRenderer(antialias: boolean): void {
    const canvas = document.createElement('canvas');
    canvas.className = 'game-canvas';
    canvas.setAttribute('role', 'application');
    canvas.setAttribute('aria-label', 'ROTORFIELD 3D flight simulator view');
    canvas.tabIndex = 0;
    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl2', {
        antialias,
        alpha: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false
      }) as WebGL2RenderingContext | null;
    } catch {
      gl = null;
    }
    if (!gl) {
      canvas.remove();
      throw new Error('WebGL2 is not available in this browser or GPU.');
    }
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias });
    } catch (err) {
      canvas.remove();
      throw err instanceof Error ? err : new Error(String(err));
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = this.settings.video.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.info.autoReset = false;
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas = canvas;
    this.renderer = renderer;
    this.container.prepend(canvas);
    this.resizeObserver?.disconnect();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }
  }

  private createSignalPipeline(): void {
    if (!this.renderer) {
      this.signalPipeline?.dispose();
      this.signalPipeline = null;
      return;
    }
    try {
      this.signalPipeline?.dispose();
      this.signalPipeline = new SignalPipeline(this.renderer);
      this.signalPipeline.setTargetScale(
        QUALITY_PRESETS[this.settings.video.quality]?.signalTargetScale ?? 1
      );
      this.signalPipeline.setMode(this.settings.video.signalMode ?? 'digital');
      this.signalPipeline.setSize(
        this.viewportWidth,
        this.viewportHeight,
        this.renderer.getPixelRatio()
      );
    } catch {
      this.signalPipeline = null;
    }
  }

  private recreateRenderer(): void {
    if (!this.ready) return;
    const oldCanvas = this.canvas;
    try {
      oldCanvas?.removeEventListener('webglcontextlost', this.onContextLost);
      this.signalPipeline?.dispose();
      this.signalPipeline = null;
      this.renderer?.dispose();
      oldCanvas?.remove();
      this.renderer = null;
      this.canvas = null;
      this.createRenderer(this.settings.video.antialias);
      this.createSignalPipeline();
      this.handleResize();
      this.applyVideoSettings();
      this.renderFrame(0, 0);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.callbacks.onFatal?.(`WebGL2 renderer could not be recreated. ${message}`, 'webgl');
    }
  }

  private applySignalMode(): void {
    const mode = this.settings.video.signalMode ?? 'digital';
    this.container.dataset.signalMode = mode;
    if (this.hud) this.hud.root.dataset.signalMode = mode;
    this.signalPipeline?.setMode(mode);
  }

  private applyExposure(): void {
    if (!this.renderer || !this.mapVisual) return;
    const lowScale = this.settings.video.quality === 'low' ? 0.94 : 1;
    this.renderer.toneMappingExposure = Math.min(2.2, this.mapVisual.exposure * lowScale);
  }

  private applyVideoSettings(): void {
    if (!this.renderer) return;
    const v = this.settings.video;
    this.renderer.shadowMap.enabled = v.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.mapVisual?.setShadows(v.shadows, shadowMapSizeFor(v.quality));
    this.applyExposure();
    this.handleResize();
  }

  private handleResize(): void {
    if (!this.renderer || !this.cameraRig) return;
    const width = Math.max(1, this.container.clientWidth || window.innerWidth || 1280);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight || 720);
    this.viewportWidth = width;
    this.viewportHeight = height;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const cap = Math.max(1, Math.min(3, this.settings.video.dprCap));
    const scale = Math.max(0.5, Math.min(1.25, this.settings.video.renderScale / 100));
    const pixelRatio = Math.min(dpr, cap) * scale;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.signalPipeline?.setSize(width, height, pixelRatio);
    if (this.canvas) {
      this.canvas.style.width = '100%';
      this.canvas.style.height = '100%';
    }
    this.cameraRig.setAspect(width / height);
  }

  // -------------------------------------------------------------------------
  // Event listeners
  // -------------------------------------------------------------------------

  private attachListeners(): void {
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('pointerdown', this.onPointerDown);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  private detachListeners(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('pointerdown', this.onPointerDown);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.canvas?.removeEventListener('webglcontextlost', this.onContextLost);
  }

  private onPointerDown = (): void => {
    this.audio.unlock();
  };

  private onKeyDown = (event: KeyboardEvent): void => {
    if (this.disposed) return;
    if (event.code === 'F3') {
      event.preventDefault();
      this.debugVisible = !this.debugVisible;
      if (!this.debugVisible) this.hud?.setDebugText('', false);
      return;
    }
    if (!this.ready) return;
    if (!this.isInteractive()) return;
    if (isEditableTarget(event.target)) return;
    this.audio.unlock();
    const handled = this.keyboard.handleKeyDown(event.code, event.repeat);
    if (handled) event.preventDefault();
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    this.keyboard.handleKeyUp(event.code);
  };

  private onWindowBlur = (): void => {
    if (!this.ready || this.disposed) return;
    if (this.isInteractive()) this.autoPause('blur');
  };

  private onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.hidden && this.isInteractive()) {
      this.autoPause('hidden');
    }
  };

  private onContextLost = (event: Event): void => {
    event.preventDefault();
    if (this.disposed) return;
    this.contextLost = true;
    this.keyboard.setEnabled(false);
    this.keyboard.reset();
    this.run?.disarm();
    this.audio.update({ motorAverage: 0, throttle: 0, speed: 0, active: false }, true);
    this.callbacks.onFatal?.('The WebGL context was lost. Reload to restart the simulator.', 'context-lost');
  };

  private isInteractive(): boolean {
    return this.ready && !this.paused && !this.resultFrozen && !this.lessonDone && !this.contextLost && !this.disposed;
  }

  // -------------------------------------------------------------------------
  // Pause / reset
  // -------------------------------------------------------------------------

  private autoPause(reason: PauseReason): void {
    if (!this.isInteractive()) return;
    this.pause(reason);
  }

  private pause(reason: PauseReason): void {
    if (!this.isInteractive()) return;
    this.paused = true;
    this.pauseReason = reason;
    this.hintMessage = '';
    this.hintUntil = -1;
    this.run.disarm();
    this.keyboard.setEnabled(false);
    this.keyboard.reset();
    this.accumulator = 0;
    this.syncRenderPoseToCurrent();
    this.audio.update({ motorAverage: 0, throttle: 0, speed: 0, active: false }, true);
    this.callbacks.onPauseChange?.(true, reason);
    this.refreshHudAndPrompt(false);
  }

  private resetEntryControls(): void {
    const pad = this.radio.pad;
    const profile = this.radioProfile;
    this.modeButtonEdge.reset(false);
    if (pad && profile && this.radio.status === 'connected') {
      this.armEdge.reset(armActive(pad, profile.arm));
      if (profile.mode.kind === 'axis') {
        this.flightMode = modeAxisActive(pad, profile.mode);
      } else {
        this.flightMode = this.settings.flight.defaultMode;
        if (profile.mode.kind === 'button') {
          this.modeButtonEdge.reset(modeButtonPressed(pad, profile.mode));
        }
      }
    } else {
      this.armEdge.reset(false);
      this.flightMode = this.settings.flight.defaultMode;
    }
  }

  private resetArmDetector(): void {
    const pad = this.radio.pad;
    const profile = this.radioProfile;
    if (pad && profile && this.radio.status === 'connected') {
      this.armEdge.reset(armActive(pad, profile.arm));
    } else {
      this.armEdge.reset(false);
    }
  }

  // -------------------------------------------------------------------------
  // Radio polling / input
  // -------------------------------------------------------------------------

  private pollRadio(dt: number): RadioTrackerUpdate | null {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null;
    const pads = navigator.getGamepads();
    const update = this.radio.update(
      pads as unknown as ArrayLike<GamepadLike | null | undefined>,
      this.profiles,
      dt,
      this.settings.controls.activeDeviceId
    );
    this.currentRadioUpdate = update;

    if (update.disconnected) {
      this.handleRadioDisconnected();
    }
    if (update.connected) {
      this.handleRadioConnected();
    }
    const key = update.profile ? `${update.profile.deviceId}|${update.profile.updatedAt}` : null;
    if (key !== this.profileKey) {
      this.profileKey = key;
      this.radioProfile = update.profile;
      if (this.entryInitialized) this.handleProfileChanged();
    }
    return update;
  }

  private handleRadioConnected(): void {
    const pad = this.radio.pad;
    const profile = this.radio.profile;
    if (!pad || !profile) return;
    if (this.isInteractive() && this.run.armed) {
      this.run.disarm();
    }
    this.radioProfile = profile;
    this.profileKey = `${profile.deviceId}|${profile.updatedAt}`;
    this.resetEntryControls();
  }

  private handleRadioDisconnected(): void {
    this.radioProfile = null;
    this.profileKey = null;
    if (this.resultFrozen || this.contextLost) return;
    if (this.paused) return;
    if (this.isInteractive()) {
      this.run.disarm();
      this.pause('disconnect');
    }
  }

  private handleProfileChanged(): void {
    if (!this.radioProfile) {
      this.armEdge.reset(false);
      this.modeButtonEdge.reset(false);
      return;
    }
    if (this.isInteractive() && this.run.armed) {
      this.run.disarm();
    }
    this.resetEntryControls();
  }

  private tryArm(throttle: number): void {
    if (!this.run || this.run.armed) return;
    if (this.run.tryArm(throttle)) {
      this.activeTuning = copyTuning(this.settings);
      this.hintMessage = '';
      this.hintUntil = -1;
      this.audio.unlock();
    } else if (throttle >= 0.05) {
      this.showHint('Throttle must be below 5% to arm', 'warning');
    }
  }

  private showHint(message: string, _tone: 'normal' | 'warning' | 'success'): void {
    this.hintMessage = message;
    this.hintUntil = this.run.simTime + 1.8;
  }

  private pollActiveInput(dt: number): boolean {
    const kb = this.keyboard.update(dt);
    const pad = this.radio.pad;
    const profile = this.radioProfile;
    const radioValid = this.radio.status === 'connected' && Boolean(pad && profile);

    // Universal keyboard edges.
    if (kb.pauseEdge) {
      this.pause('manual');
      return false;
    }
    if (kb.settingsEdge) {
      this.pause('settings');
      this.callbacks.onRequestSettings?.();
      return false;
    }
    if (kb.cameraEdge) {
      this.cycleCamera();
    }
    if (kb.aircraftCycleEdge) {
      this.cycleAircraft();
    }
    if (kb.resetEdge) {
      this.requestManualReset();
    }

    let sticks: SimInput;
    let source: 'radio' | 'keyboard';
    if (radioValid && pad && profile) {
      const rs = applyProfileToSticks(pad, profile, this.settings.flight.deadband);
      sticks = {
        throttle: rs.throttle,
        roll: rs.roll,
        pitch: rs.pitch,
        yaw: rs.yaw,
        rawRoll: rs.rawRoll,
        rawPitch: rs.rawPitch,
        rawYaw: rs.rawYaw
      };
      source = 'radio';
    } else {
      sticks = kb.input;
      source = 'keyboard';
    }

    // Flight mode selection.
    if (radioValid && pad && profile) {
      if (profile.mode.kind === 'axis') {
        this.flightMode = modeAxisActive(pad, profile.mode);
      } else if (profile.mode.kind === 'button') {
        const pressed = modeButtonPressed(pad, profile.mode);
        if (this.modeButtonEdge.update(pressed)) {
          this.flightMode = nextFlightMode(this.flightMode);
        }
      } else if (kb.modeCycleEdge) {
        this.flightMode = nextFlightMode(this.flightMode);
      }
    } else if (kb.modeCycleEdge) {
      this.flightMode = nextFlightMode(this.flightMode);
    }

    // ARM input: radio when valid, otherwise keyboard.
    if (radioValid && pad && profile) {
      const active = armActive(pad, profile.arm);
      const rising = this.armEdge.update(active);
      if (rising) this.tryArm(sticks.throttle);
    } else if (kb.armEdge) {
      this.tryArm(sticks.throttle);
    }

    this.frameInput = sticks;
    this.lastStickDisplay = {
      throttle: sticks.throttle,
      roll: sticks.roll ?? 0,
      pitch: sticks.pitch ?? 0,
      yaw: sticks.yaw ?? 0,
      source
    };
    this.lastHudThrottle = sticks.throttle;
    return true;
  }

  private cycleCamera(): void {
    const next = nextCameraMode(this.settings.camera.mode);
    this.settings = { ...this.settings, camera: { ...this.settings.camera, mode: next } };
    this.camSnapPending = true;
    this.callbacks.onCameraModeChange?.(next);
  }

  // -------------------------------------------------------------------------
  // Simulation stepping
  // -------------------------------------------------------------------------

  private copyCurrPoseToPrev(): void {
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
  }

  private copyStateToCurrPose(): void {
    const s = this.run.flight.state;
    this.currPos.set(s.position.x, s.position.y, s.position.z);
    this.currQuat.set(s.quaternion.x, s.quaternion.y, s.quaternion.z, s.quaternion.w);
  }

  private syncRenderPoseToCurrent(): void {
    if (!this.run) return;
    this.copyStateToCurrPose();
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
    this.renderPos.copy(this.currPos);
    this.renderQuat.copy(this.currQuat);
  }

  private processRunEvents(): void {
    if (!this.run) return;
    const events = this.run.drainEvents();
    if (events.length === 0) return;
    let gateStateDirty = false;
    for (const ev of events) {
      switch (ev.type) {
        case 'armed':
          break;
        case 'crash':
          this.audio.crashThud();
          this.hintMessage = '';
          this.hintUntil = -1;
          this.resetArmDetector();
          this.syncRenderPoseToCurrent();
          gateStateDirty = true;
          break;
        case 'gatePassed':
          this.audio.gateChime();
          gateStateDirty = true;
          break;
        case 'lapCompleted':
          this.audio.lapChime();
          this.hud.showSplit(ev.lap, ev.lapTimeMs, this.run.simTime);
          gateStateDirty = true;
          break;
        case 'raceFinished':
          this.handleRaceFinished(ev.result);
          gateStateDirty = true;
          break;
        case 'lessonProgress':
          this.handleLessonProgress(ev);
          break;
      }
    }
    if (gateStateDirty) this.updateGateVisuals();
  }

  private updateGateVisuals(): void {
    if (!this.trackVisuals || this.routeIds.length === 0) return;
    const t = this.run;
    const isSchool = this.request.kind === 'school';
    const finished = isSchool ? t.lessonCompleted : t.phase === 'finished';
    const nextIndex = finished ? this.routeIds.length : t.nextGateIndex;
    const key = `${t.lap}|${nextIndex}|${finished}|${isSchool ? t.lessonCompleted : t.phase}`;
    if (key === this.lastGateStateKey) return;
    this.lastGateStateKey = key;
    this.trackVisuals.updateGateStates({
      routeIds: this.routeIds,
      nextIndex,
      finished
    });
  }

  private handleRaceFinished(result: RaceResult): void {
    this.resultFrozen = true;
    this.accumulator = 0;
    this.run.disarm();
    this.keyboard.setEnabled(false);
    this.keyboard.reset();
    this.syncRenderPoseToCurrent();
    this.audio.finishChime();
    this.hud.setPrompt('');
    this.callbacks.onRaceFinished?.(result);
  }

  private handleLessonProgress(ev: {
    type: 'lessonProgress';
    lessonId: LessonId;
    stage: number;
    completed: boolean;
    timeMs?: number;
    lapMs?: number;
  }): void {
    if (!ev.completed) return;
    this.lessonDone = true;
    this.accumulator = 0;
    this.keyboard.setEnabled(false);
    this.keyboard.reset();
    this.syncRenderPoseToCurrent();
    this.hintMessage = '';
    this.hintUntil = -1;
    this.audio.lessonChime();
    this.audio.update({ motorAverage: 0, throttle: 0, speed: 0, active: false }, true);
    this.callbacks.onLessonComplete?.(ev.lessonId, {
      timeMs: ev.timeMs ?? 0,
      ...(ev.lapMs !== undefined ? { lapMs: ev.lapMs } : {})
    });
  }

  private setupLessonPanel(): void {
    if (!this.hud || !this.run.lessonRuntime || this.lessonPanelBuilt) return;
    this.lessonPanelBuilt = true;
    const lesson = this.run.lessonRuntime.lesson;
    const root = this.hud.lessonContainer;
    root.innerHTML = '';
    root.hidden = false;
    root.dataset.testid = 'lesson-panel';

    const head = document.createElement('div');
    head.className = 'lesson-head';
    const title = document.createElement('h2');
    title.textContent = lesson.name;
    title.dataset.testid = 'lesson-title';
    this.lessonTimerEl = document.createElement('span');
    this.lessonTimerEl.className = 'lesson-timer mono';
    this.lessonTimerEl.dataset.testid = 'lesson-timer';
    head.append(title, this.lessonTimerEl);
    root.appendChild(head);

    const modeTag = document.createElement('div');
    modeTag.className = 'lesson-tags';
    modeTag.textContent = lesson.lockedMode === 'acro' ? 'MODE LOCKED · ACRO' : 'MODE · YOUR CURRENT MODE';
    root.appendChild(modeTag);

    const instruction = document.createElement('p');
    instruction.className = 'lesson-instruction';
    instruction.textContent = lesson.instruction;
    root.appendChild(instruction);

    const list = document.createElement('ul');
    list.className = 'lesson-checks';
    list.dataset.testid = 'lesson-checklist';
    for (const cp of lesson.checkpoints) {
      const li = document.createElement('li');
      const marker = document.createElement('span');
      marker.className = 'lesson-marker';
      marker.textContent = '○';
      marker.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.textContent = cp;
      li.append(marker, label);
      list.appendChild(li);
      this.lessonChecksEls.push({ li, marker, label });
    }
    root.appendChild(list);

    const prog = document.createElement('div');
    prog.className = 'lesson-progress';
    this.lessonProgressLabel = document.createElement('span');
    this.lessonProgressLabel.className = 'lesson-progress-label';
    const bar = document.createElement('div');
    bar.className = 'lesson-progress-bar';
    this.lessonProgressFill = document.createElement('div');
    this.lessonProgressFill.className = 'lesson-progress-fill';
    bar.appendChild(this.lessonProgressFill);
    prog.append(this.lessonProgressLabel, bar);
    prog.hidden = true;
    this.lessonProgressWrap = prog;
    root.appendChild(prog);

    this.lessonExtraEl = document.createElement('p');
    this.lessonExtraEl.className = 'lesson-extra';
    root.appendChild(this.lessonExtraEl);

    this.lessonCompleteEl = document.createElement('div');
    this.lessonCompleteEl.className = 'lesson-complete';
    this.lessonCompleteEl.dataset.testid = 'lesson-complete';
    this.lessonCompleteEl.textContent = 'LESSON COMPLETE';
    this.lessonCompleteEl.hidden = true;
    root.appendChild(this.lessonCompleteEl);

    const actions = document.createElement('div');
    actions.className = 'lesson-actions';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn';
    retry.textContent = 'Retry';
    retry.dataset.testid = 'lesson-retry';
    retry.addEventListener('click', () => this.retryLesson());
    const exit = document.createElement('button');
    exit.type = 'button';
    exit.className = 'btn';
    exit.textContent = 'Exit';
    exit.dataset.testid = 'lesson-exit';
    exit.addEventListener('click', () => this.callbacks.onExitToMenu?.());
    actions.append(retry, exit);
    root.appendChild(actions);
  }

  retryLesson(): void {
    if (!this.ready || !this.run || this.request.kind !== 'school') return;
    this.lessonDone = false;
    this.paused = false;
    this.pauseReason = null;
    this.run.restartSchoolLesson(this.flightMode);
    this.activeTuning = copyTuning(this.settings);
    this.accumulator = 0;
    this.hintMessage = '';
    this.hintUntil = -1;
    this.syncRenderPoseToCurrent();
    this.camSnapPending = true;
    this.keyboard.setEnabled(true);
    this.keyboard.reset();
    this.resetEntryControls();
    this.lastGateStateKey = '';
    this.lessonLastKey = '';
    this.updateGateVisuals();
    this.callbacks.onPauseChange?.(false, null);
    this.audio.update({ motorAverage: 0, throttle: 0, speed: 0, active: false }, true);
    this.canvas?.focus({ preventScroll: true });
    this.refreshHudAndPrompt(false);
  }

  private refreshLessonPanel(): void {
    if (this.request.kind !== 'school' || !this.run.lessonRuntime || !this.lessonPanelBuilt) return;
    const snap = this.run.lessonRuntime.hudSnapshot();
    if (this.lessonTimerEl) {
      const timerText = formatTime(snap.elapsedMs);
      if (this.lessonTimerEl.textContent !== timerText) this.lessonTimerEl.textContent = timerText;
    }
    snap.checks.forEach((check, i) => {
      const entry = this.lessonChecksEls[i];
      if (!entry) return;
      const marker = check.done ? '✓' : check.active ? '●' : '○';
      if (entry.marker.textContent !== marker) entry.marker.textContent = marker;
      if (entry.label.textContent !== check.label) entry.label.textContent = check.label;
      entry.li.classList.toggle('done', check.done);
      entry.li.classList.toggle('active', check.active);
      entry.li.dataset.done = check.done ? 'true' : 'false';
    });
    if (this.lessonProgressWrap && this.lessonProgressFill && this.lessonProgressLabel) {
      if (snap.progress) {
        this.lessonProgressWrap.hidden = false;
        this.lessonProgressLabel.textContent = `${snap.progress.label}: ${snap.progress.value.toFixed(2)} / ${snap.progress.max.toFixed(2)} s`;
        const pct = Math.max(0, Math.min(100, (snap.progress.value / snap.progress.max) * 100));
        this.lessonProgressFill.style.width = `${pct.toFixed(1)}%`;
      } else {
        this.lessonProgressWrap.hidden = true;
      }
    }
    if (this.lessonExtraEl) {
      const extra = snap.extra ?? '';
      if (this.lessonExtraEl.textContent !== extra) this.lessonExtraEl.textContent = extra;
    }
    if (this.lessonCompleteEl) this.lessonCompleteEl.hidden = !snap.completed;

    // Ring visuals state.
    if (this.ringVisuals && this.run.lessonRuntime.lesson.rings.length > 0) {
      const ringCount = this.run.lessonRuntime.lesson.rings.length;
      const passed = snap.checks.slice(0, ringCount).map((c) => c.done);
      const current = snap.completed ? -1 : passed.findIndex((d) => !d);
      const key = `${passed.map((p) => (p ? 1 : 0)).join('')}|${current}|${snap.completed}`;
      if (key !== this.lessonLastKey) {
        this.lessonLastKey = key;
        this.ringVisuals.updateStates(passed, current, snap.completed);
      }
    }
  }

  private updateCountdownAudio(): void {
    if (this.request.kind !== 'race' && this.request.kind !== 'test') return;
    const phase = this.run.phase;
    if (phase === 'countdown') {
      const ceil = Math.ceil(this.run.countdownRemaining);
      if (this.lastRacePhase !== 'countdown') {
        this.audio.countdownBeep(false);
        this.lastCountdownCeil = 3;
      } else if (ceil !== this.lastCountdownCeil) {
        if (ceil >= 1 && ceil <= 3) this.audio.countdownBeep(false);
        this.lastCountdownCeil = ceil;
      }
    } else if (this.lastRacePhase === 'countdown' && phase === 'running') {
      this.audio.countdownBeep(true);
      this.hud.noteGo(this.run.simTime);
      this.lastCountdownCeil = null;
    } else if (phase === 'ready' || phase === 'finished') {
      this.lastCountdownCeil = null;
    }
    this.lastRacePhase = phase;
  }

  // -------------------------------------------------------------------------
  // Main loop
  // -------------------------------------------------------------------------

  private frame = (timeMs: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    if (!this.ready) return;
    const rawDt = (timeMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = timeMs;
    const dt = Math.max(0, Math.min(0.1, rawDt));
    if (rawDt > 0) {
      this.fps = this.fps * 0.92 + (1 / rawDt) * 0.08;
    }

    if (this.contextLost) {
      this.updateDebug(dt);
      return;
    }
    const frozen = this.paused || this.resultFrozen || this.lessonDone;

    // Radio is sampled once per animation frame, even while paused, so
    // reconnects and profile updates are noticed before resuming.
    const radioUpdate = this.pollRadio(dt);
    if (!this.entryInitialized && radioUpdate) {
      this.entryInitialized = true;
      this.resetEntryControls();
    }

    let ranActive = false;
    if (this.isInteractive()) {
      ranActive = true;
      const proceed = this.pollActiveInput(dt);
      if (proceed && !this.paused && !this.resultFrozen) {
        this.accumulator += dt;
        let steps = 0;
        while (this.accumulator >= FIXED_DT && steps < MAX_STEPS_PER_FRAME) {
          this.copyCurrPoseToPrev();
          this.run.step(FIXED_DT, this.frameInput, this.flightMode, this.activeTuning);
          this.copyStateToCurrPose();
          this.accumulator -= FIXED_DT;
          steps++;
          if (this.run.phase === 'finished') {
            this.accumulator = 0;
            break;
          }
        }
        if (steps >= MAX_STEPS_PER_FRAME && this.accumulator >= FIXED_DT) {
          this.accumulator = 0;
        }
        this.lastSimSteps = steps;
        this.processRunEvents();
        this.updateCountdownAudio();
        this.refreshHudAndPrompt(radioUpdate !== null);
      }
    }

    if (!ranActive || frozen) {
      this.lastSimSteps = 0;
    }

    const alpha = frozen ? 0 : Math.max(0, Math.min(1, this.accumulator / FIXED_DT));
    this.renderFrame(frozen ? 0 : dt, alpha);
    this.refreshHudAndPrompt(radioUpdate !== null);
    this.updateAudio();
    this.updateDebug(dt);
  };

  private renderFrame(dtVisual: number, alpha: number): void {
    if (!this.renderer || !this.cameraRig || !this.drone || !this.run) return;
    this.renderer.info.reset();
    const frozen = this.paused || this.resultFrozen || this.lessonDone;
    if (frozen) {
      this.renderPos.copy(this.currPos);
      this.renderQuat.copy(this.currQuat);
    } else {
      this.renderPos.lerpVectors(this.prevPos, this.currPos, alpha);
      this.renderQuat.slerpQuaternions(this.prevQuat, this.currQuat, alpha);
    }
    this.drone.setPose(this.renderPos, this.renderQuat);
    this.drone.group.visible = this.settings.camera.mode !== 'fpv';
    if (!frozen) {
      this.drone.spin(dtVisual, this.run.flight.state.motors);
    }
    this.mapVisual.setCameraMode(this.settings.camera.mode);
    this.cameraRig.update(
      dtVisual,
      this.renderPos,
      this.renderQuat,
      this.settings.camera,
      this.camSnapPending,
      { forwardM: this.droneSpec.fpvCamForwardM, upM: this.droneSpec.fpvCamUpM },
      this.droneSpec.kind === 'wing' ? this.droneSpec.wingspanM * 3 : 0
    );
    this.camSnapPending = false;
    const camPos = this.cameraRig.camera.position;
    this.mapVisual.setViewpoint(camPos.x, camPos.y, camPos.z);
    this.mapVisual.setWind(this.run.telemetry.windX, this.run.telemetry.windZ);
    const shadowDirty = this.mapVisual.setShadowFocus(
      this.renderPos.x,
      this.renderPos.y,
      this.renderPos.z
    );
    if (shadowDirty) this.renderer.shadowMap.needsUpdate = true;
    if (!frozen) {
      this.mapVisual.tick(this.run.simTime);
    }
    if (this.trackVisuals && !frozen) {
      this.trackVisuals.tick(this.run.simTime);
    }
    if (this.ringVisuals && !frozen) {
      this.ringVisuals.tick(this.run.simTime);
    }
    const frameState = {
      timeSec: this.run.simTime,
      quality: this.run.telemetry.linkQuality,
      distanceRatio: this.run.telemetry.linkDistanceRatio,
      obstruction: this.run.telemetry.linkObstruction,
      linkLost: this.run.telemetry.failsafe || this.run.telemetry.linkStatus === 'lost'
    };
    if (this.signalPipeline) {
      try {
        this.signalPipeline.render(this.scene, this.cameraRig.camera, frameState);
      } catch {
        this.signalPipeline = null;
        this.renderer.render(this.scene, this.cameraRig.camera);
      }
    } else {
      this.renderer.render(this.scene, this.cameraRig.camera);
    }
  }

  private updateAudio(): void {
    const t = this.run.telemetry;
    const frozen = this.paused || this.resultFrozen || this.lessonDone;
    const active = !frozen && (this.run.armed || t.motorAverage > 0.01);
    this.audio.update(
      {
        motorAverage: frozen ? 0 : t.motorAverage,
        throttle: frozen ? 0 : t.throttle,
        speed: frozen ? 0 : t.speed,
        active
      },
      frozen
    );
  }

  // -------------------------------------------------------------------------
  // HUD / prompt / marker
  // -------------------------------------------------------------------------

  private inputSourceNote(radioUpdate: RadioTrackerUpdate | null): string {
    const pad = this.radio.pad;
    const profile = this.radioProfile;
    const radioValid = this.radio.status === 'connected' && Boolean(pad && profile);
    if (radioValid && profile) {
      const mode = profile.mode.kind === 'none' ? 'M or radio cycles mode' : 'Radio mode switch';
      return `RADIO: ARM switch · ${mode} · R reset · C camera · Esc pause`;
    }
    if (this.radio.status === 'needs-calibration') {
      return 'CONTROLLER NEEDS CALIBRATION · KEYBOARD: Space arm · W/S throttle · Arrows roll/pitch · A/D yaw · M mode · R reset · C camera · Esc pause';
    }
    if (this.radio.status === 'disconnected') {
      return 'RADIO DISCONNECTED · KEYBOARD: Space arm · W/S throttle · Arrows roll/pitch · A/D yaw · M mode · R reset · C camera · Esc pause';
    }
    if (radioUpdate) {
      // no controller connected
    }
    return 'KEYBOARD: Space arm · W/S throttle · Arrows roll/pitch · A/D yaw · M mode · R reset · C camera · Esc pause';
  }

  private refreshHudAndPrompt(radioUpdatePresent: boolean): void {
    if (!this.hud || !this.run) return;
    if (this.request.kind === 'school') this.refreshLessonPanel();
    const t = this.run.telemetry;
    const radioUpdate = this.currentRadioUpdate;
    const sourceNote = this.inputSourceNote(radioUpdate);
    this.hud.update(
      t,
      this.request.kind,
      this.settings,
      this.lastStickDisplay,
      this.settings.camera.mode,
      sourceNote
    );
    void radioUpdatePresent;
    void radioUpdate;

    // Prompt.
    let prompt = '';
    let tone: 'normal' | 'warning' | 'success' = 'normal';
    const kind = this.request.kind;
    const raceLike = kind === 'race' || kind === 'test';
    const batteryEmpty =
      this.run.battery.isEmpty && !this.run.armed && this.run.crashFadeRemaining <= 0;
    if (this.resultFrozen) {
      prompt = '';
    } else if (t.failsafe && this.run.armed) {
      prompt = t.returningHome ? 'NO LINK — RETURNING HOME' : 'NO LINK — FAILSAFE';
      tone = 'warning';
    } else if (this.hintMessage && this.run.simTime < this.hintUntil && !this.paused && !this.resultFrozen) {
      prompt = this.hintMessage;
      tone = 'warning';
    } else if (batteryEmpty) {
      prompt = 'Battery empty — press R to reset';
      tone = 'warning';
    } else if (this.droneSpec.kind === 'wing' && this.run.armed && t.grounded && t.crashFadeRemaining <= 0) {
      prompt = 'Throttle up to hand-launch';
    } else if (this.droneSpec.kind === 'wing' && this.run.armed && !t.grounded && t.stalled && t.crashFadeRemaining <= 0) {
      prompt = 'STALL — lower nose and add throttle';
      tone = 'warning';
    } else if (raceLike) {
      if (this.run.phase === 'ready') {
        prompt = 'Arm with throttle low';
      } else if (this.run.phase === 'countdown') {
        prompt = 'Countdown running — disarm cancels';
      } else if (this.run.phase === 'running' && !this.run.armed && this.run.crashFadeRemaining <= 0) {
        prompt = 'Re-arm with throttle low';
      }
    } else if (kind === 'free') {
      if (!this.run.armed && this.run.crashFadeRemaining <= 0) {
        prompt = 'Arm with throttle low';
      }
    } else if (kind === 'school') {
      prompt = this.schoolPrompt();
    }
    this.hud.setPrompt(prompt, tone);

    // Gate marker.
    let markerShown = false;
    if (
      this.settings.display.gateMarker &&
      this.routeIds.length > 0 &&
      !this.resultFrozen &&
      !this.lessonDone &&
      this.request.kind !== 'free'
    ) {
      const gate = this.run.nextGate();
      if (gate && t.nextGateDistance !== null) {
        const projected = this.cameraRig.projectToScreen(
          gate.x,
          gateApertureCenterY(gate),
          gate.z,
          this.viewportWidth,
          this.viewportHeight
        );
        this.hud.updateMarker(
          {
            x: projected.x,
            y: projected.y,
            behind: projected.behind,
            number: this.run.nextGateIndex + 1,
            distance: t.nextGateDistance,
            width: this.viewportWidth,
            height: this.viewportHeight
          },
          this.settings.display.gateMarker
        );
        markerShown = true;
      }
    }
    if (!markerShown) this.hud.updateMarker(null, false);
  }

  private schoolPrompt(): string {
    if (this.resultFrozen || this.lessonDone) return '';
    if (this.run.crashFadeRemaining > 0) return '';
    if (!this.run.armed) return 'Arm with throttle low';
    return '';
  }

  private updateDebug(dt: number): void {
    if (!this.ready) return;
    this.debugTimer += dt;
    if (!this.debugVisible) return;
    if (this.debugTimer < 0.2) return;
    this.debugTimer = 0;
    const info = this.renderer?.info.render;
    const s = this.run?.flight.state;
    const t = this.run?.telemetry;
    const lines = [
      `ROTORFIELD debug (display only)`,
      `fps ${this.fps.toFixed(0)} · frame ${(dt * 1000).toFixed(1)} ms · draw calls ${info?.calls ?? 0} · tris ${info?.triangles ?? 0} · exposure ${(this.renderer?.toneMappingExposure ?? 0).toFixed(2)}`,
      `sim steps/frame ${this.lastSimSteps} · accumulator ${this.accumulator.toFixed(4)} s`,
      `pos ${s ? `${s.position.x.toFixed(2)}, ${s.position.y.toFixed(2)}, ${s.position.z.toFixed(2)}` : '-'} · speed ${this.run?.telemetry.speed.toFixed(2) ?? '-'} m/s`,
      `battery ${t ? `${t.batteryVoltageV.toFixed(1)}V ${t.batteryPercent.toFixed(0)}% ${t.flightTimeSec.toFixed(1)}s` : '-'}`,
      `camera ${this.settings.camera.mode} · own model ${this.drone?.group.visible ? 'visible' : 'hidden'} · dpr ${this.renderer?.getPixelRatio().toFixed(2) ?? '-'} · quality ${this.settings.video.quality}`,
      `aircraft ${this.droneSpec.name} (${this.droneSpec.id}) · ${this.droneSpec.kind} · ${this.droneSpec.massKg.toFixed(2)} kg · ${this.droneSpec.maxThrustN} N`,
      `airspeed ${t ? t.airspeed.toFixed(1) : '-'} m/s · α ${t ? t.alphaDeg.toFixed(1) : '-'}° · stalled ${t ? t.stalled : false} · launched ${t ? t.launched : false}`,
      `radio ${this.radio.status} · profile ${this.radioProfile?.deviceId ?? 'none'} · audio ${this.audio.hasContext ? 'on' : 'off'}`,
      `link q=${t ? Math.round(t.linkQuality * 100) : '-'} obst=${t ? t.linkObstruction.toFixed(2) : '-'} hits=${t?.linkOccluderHits ?? 0} fail=${t?.failsafe ?? false} signal=${this.settings.video.signalMode ?? 'digital'} mode`,
      `WIND ${t ? t.windSpeedMps.toFixed(1) : '-'} m/s (${t ? Math.round(t.windDirDeg) : '-'}°) TURB ${t ? t.turbulenceMps.toFixed(1) : '-'}`,
      `SIGNAL ${this.settings.video.signalMode ?? 'digital'} · OBST ${t ? t.linkObstruction.toFixed(2) : '-'}`,
      `phase ${this.run?.phase ?? '-'} · armed ${this.run?.armed ?? false} · paused ${this.paused} · failsafe ${t?.failsafe ?? false} · rth ${t?.returningHome ?? false}`
    ];
    this.hud.setDebugText(lines.join('\n'), true);
  }
}

