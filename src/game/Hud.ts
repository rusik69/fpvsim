import type { FlightMode, Settings } from '../data/schemas';
import type { RunKind, Telemetry } from './Run';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  testId?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (testId) node.dataset.testid = testId;
  return node;
}

export interface HudStickDisplay {
  throttle: number;
  roll: number;
  pitch: number;
  yaw: number;
  source: 'radio' | 'keyboard';
}

export interface GateMarkerInput {
  x: number;
  y: number;
  behind: boolean;
  number: number;
  distance: number;
  width: number;
  height: number;
}

function formatTime(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalSeconds = Math.floor(clamped / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const millis = Math.floor(clamped % 1000);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export class Hud {
  readonly root: HTMLDivElement;
  private modeValue: HTMLSpanElement;
  private armValue: HTMLSpanElement;
  private armBox: HTMLDivElement;
  private osdBox: HTMLDivElement;
  private throttleFill: HTMLDivElement;
  private throttleText: HTMLSpanElement;
  private speedText: HTMLSpanElement;
  private altitudeText: HTMLSpanElement;
  private airspeedRow: HTMLDivElement;
  private airspeedText: HTMLSpanElement;
  private stallRow: HTMLDivElement;
  private cameraText: HTMLSpanElement;
  private racePanel: HTMLDivElement;
  private lapText: HTMLSpanElement;
  private timerText: HTMLSpanElement;
  private nextGateText: HTMLSpanElement;
  private prompt: HTMLDivElement;
  private countdown: HTMLDivElement;
  private fade: HTMLDivElement;
  private split: HTMLDivElement;
  private hint: HTMLDivElement;
  private marker: HTMLDivElement;
  private markerArrow: HTMLSpanElement;
  private markerNum: HTMLSpanElement;
  private markerDist: HTMLSpanElement;
  private sticks: HTMLDivElement;
  private stickDot: HTMLDivElement;
  private throttleBarFill: HTMLDivElement;
  private yawDot: HTMLDivElement;
  private stickSource: HTMLSpanElement;
  private debug: HTMLPreElement;
  private lessonPanel: HTMLDivElement;
  private fpvOsd: HTMLDivElement;
  private fpvWarning: HTMLDivElement;
  private fpvLink: HTMLSpanElement;
  private fpvRssi: HTMLSpanElement;
  private fpvDistance: HTMLSpanElement;
  private fpvBattery: HTMLSpanElement;
  private fpvTimer: HTMLSpanElement;
  private fpvAltitude: HTMLSpanElement;
  private fpvSpeed: HTMLSpanElement;
  private fpvThrottle: HTMLSpanElement;
  private videoLoss: HTMLDivElement;
  private last = new Map<string, string | number | boolean>();
  private splitHideAt = -1;
  private goUntil = -1;
  private currentKind: RunKind = 'free';

  constructor(container: HTMLElement) {
    this.root = el('div', 'hud-root');
    container.appendChild(this.root);

    const top = el('div', 'hud-top');
    this.root.appendChild(top);

    const left = el('div', 'hud-left');
    top.appendChild(left);
    const modeRow = el('div', 'hud-chip');
    const modeLabel = el('span', 'hud-label');
    modeLabel.textContent = 'MODE';
    this.modeValue = el('span', 'hud-value');
    this.modeValue.dataset.testid = 'hud-mode';
    modeRow.append(modeLabel, this.modeValue);
    this.armBox = el('div', 'hud-chip hud-arm');
    this.armBox.dataset.testid = 'hud-armed';
    this.armBox.innerHTML = '<span class="hud-dot"></span><span class="hud-value">DISARMED</span>';
    this.armValue = this.armBox.querySelector('.hud-value') as HTMLSpanElement;
    left.append(modeRow, this.armBox);

    this.osdBox = el('div', 'hud-osd');
    this.osdBox.dataset.testid = 'hud-osd';
    left.appendChild(this.osdBox);

    const throttleRow = el('div', 'hud-row');
    throttleRow.append(this.label('THR'));
    const throttleTrack = el('div', 'hud-bar');
    this.throttleFill = el('div', 'hud-bar-fill');
    throttleTrack.appendChild(this.throttleFill);
    this.throttleText = el('span', 'hud-value');
    this.throttleText.dataset.testid = 'hud-throttle';
    throttleRow.append(throttleTrack, this.throttleText);
    this.osdBox.appendChild(throttleRow);

    const speedRow = el('div', 'hud-row');
    speedRow.append(this.label('SPD'));
    this.speedText = el('span', 'hud-value');
    this.speedText.dataset.testid = 'hud-speed';
    speedRow.append(this.speedText);
    this.osdBox.appendChild(speedRow);

    const altRow = el('div', 'hud-row');
    altRow.append(this.label('ALT'));
    this.altitudeText = el('span', 'hud-value');
    this.altitudeText.dataset.testid = 'hud-altitude';
    altRow.append(this.altitudeText);
    this.osdBox.appendChild(altRow);

    this.airspeedRow = el('div', 'hud-row');
    this.airspeedRow.append(this.label('AIRSPEED'));
    this.airspeedText = el('span', 'hud-value');
    this.airspeedText.dataset.testid = 'hud-airspeed';
    this.airspeedRow.append(this.airspeedText);
    this.osdBox.appendChild(this.airspeedRow);

    this.stallRow = el('div', 'hud-row hud-stall');
    this.stallRow.dataset.testid = 'hud-stall';
    this.stallRow.append(this.label('STALL'));
    this.stallRow.hidden = true;
    this.osdBox.appendChild(this.stallRow);

    const camRow = el('div', 'hud-row');
    camRow.append(this.label('CAM'));
    this.cameraText = el('span', 'hud-value');
    this.cameraText.dataset.testid = 'hud-camera';
    camRow.append(this.cameraText);
    this.osdBox.appendChild(camRow);

    this.racePanel = el('div', 'hud-race');
    this.racePanel.dataset.testid = 'hud-race';
    const lapRow = el('div', 'hud-race-row');
    lapRow.append(this.label('LAP'));
    this.lapText = el('span', 'hud-value hud-big');
    this.lapText.dataset.testid = 'hud-lap';
    lapRow.append(this.lapText);
    this.racePanel.appendChild(lapRow);
    const timerRow = el('div', 'hud-race-row');
    timerRow.append(this.label('TIME'));
    this.timerText = el('span', 'hud-value hud-big hud-mono');
    this.timerText.dataset.testid = 'hud-timer';
    timerRow.append(this.timerText);
    this.racePanel.appendChild(timerRow);
    const gateRow = el('div', 'hud-race-row');
    gateRow.append(this.label('NEXT'));
    this.nextGateText = el('span', 'hud-value');
    this.nextGateText.dataset.testid = 'hud-next-gate';
    gateRow.append(this.nextGateText);
    this.racePanel.appendChild(gateRow);
    top.appendChild(this.racePanel);

    this.countdown = el('div', 'hud-countdown');
    this.countdown.dataset.testid = 'hud-countdown';
    this.root.appendChild(this.countdown);

    this.prompt = el('div', 'hud-prompt');
    this.prompt.dataset.testid = 'hud-prompt';
    this.root.appendChild(this.prompt);

    this.split = el('div', 'hud-split');
    this.split.dataset.testid = 'hud-split';
    this.root.appendChild(this.split);

    this.fade = el('div', 'hud-fade');
    this.fade.dataset.testid = 'hud-fade';
    this.root.appendChild(this.fade);

    this.marker = el('div', 'hud-gate-marker');
    this.marker.dataset.testid = 'hud-gate-marker';
    this.markerArrow = el('span', 'hud-gate-arrow');
    this.markerArrow.textContent = '▲';
    this.markerNum = el('span', 'hud-gate-num');
    this.markerNum.textContent = '1';
    this.markerDist = el('span', 'hud-gate-dist');
    this.markerDist.textContent = '0 m';
    this.marker.append(this.markerArrow, this.markerNum, this.markerDist);
    this.root.appendChild(this.marker);

    const bottom = el('div', 'hud-bottom');
    this.root.appendChild(bottom);
    this.sticks = el('div', 'hud-sticks');
    this.sticks.dataset.testid = 'hud-sticks';
    const stickLeft = el('div', 'hud-stick-pad');
    this.stickDot = el('div', 'hud-stick-dot');
    stickLeft.appendChild(this.stickDot);
    const stickRight = el('div', 'hud-stick-columns');
    const thrTrack = el('div', 'hud-stick-track');
    this.throttleBarFill = el('div', 'hud-stick-throttle-fill');
    thrTrack.appendChild(this.throttleBarFill);
    const yawTrack = el('div', 'hud-stick-track hud-stick-horizontal');
    this.yawDot = el('div', 'hud-stick-yaw-dot');
    yawTrack.appendChild(this.yawDot);
    stickRight.append(thrTrack, yawTrack);
    this.stickSource = el('span', 'hud-stick-source');
    this.stickSource.textContent = 'KEYBOARD';
    this.sticks.append(stickLeft, stickRight, this.stickSource);
    bottom.appendChild(this.sticks);

    this.hint = el('div', 'hud-hint');
    this.hint.dataset.testid = 'hud-hint';
    this.root.appendChild(this.hint);

    this.lessonPanel = el('div', 'hud-lesson');
    this.lessonPanel.dataset.testid = 'hud-lesson';
    this.lessonPanel.hidden = true;
    this.root.appendChild(this.lessonPanel);

    this.debug = el('pre', 'hud-debug');
    this.debug.dataset.testid = 'hud-debug';
    this.debug.hidden = true;
    this.root.appendChild(this.debug);

    this.fpvOsd = el('div', 'fpv-osd');
    this.fpvOsd.dataset.testid = 'fpv-osd';
    this.fpvOsd.hidden = true;
    this.fpvWarning = el('div', 'fpv-osd-warn');
    this.fpvWarning.dataset.testid = 'fpv-warning';
    this.fpvWarning.hidden = true;
    const fpvTop = el('div', 'fpv-osd-top');
    this.fpvLink = el('span', 'fpv-osd-item');
    this.fpvLink.dataset.testid = 'fpv-link';
    this.fpvRssi = el('span', 'fpv-osd-item');
    this.fpvRssi.dataset.testid = 'fpv-rssi';
    this.fpvDistance = el('span', 'fpv-osd-item');
    this.fpvDistance.dataset.testid = 'fpv-distance';
    fpvTop.append(this.fpvLink, this.fpvRssi, this.fpvDistance);
    const fpvCrosshair = el('div', 'fpv-crosshair');
    fpvCrosshair.setAttribute('aria-hidden', 'true');
    const fpvBottom = el('div', 'fpv-osd-bottom');
    this.fpvBattery = el('span', 'fpv-osd-item');
    this.fpvBattery.dataset.testid = 'fpv-battery';
    this.fpvTimer = el('span', 'fpv-osd-item');
    this.fpvTimer.dataset.testid = 'fpv-timer';
    this.fpvAltitude = el('span', 'fpv-osd-item');
    this.fpvAltitude.dataset.testid = 'fpv-altitude';
    this.fpvSpeed = el('span', 'fpv-osd-item');
    this.fpvSpeed.dataset.testid = 'fpv-speed';
    this.fpvThrottle = el('span', 'fpv-osd-item');
    this.fpvThrottle.dataset.testid = 'fpv-throttle';
    fpvBottom.append(this.fpvBattery, this.fpvTimer, this.fpvAltitude, this.fpvSpeed, this.fpvThrottle);
    this.fpvOsd.append(this.fpvWarning, fpvTop, fpvCrosshair, fpvBottom);
    this.root.appendChild(this.fpvOsd);
    this.videoLoss = el('div', 'video-loss');
    this.videoLoss.dataset.testid = 'video-loss';
    this.videoLoss.textContent = 'NO VIDEO LINK — FAILSAFE';
    this.videoLoss.hidden = true;
    this.root.appendChild(this.videoLoss);
  }

  private label(text: string): HTMLSpanElement {
    const span = el('span', 'hud-label');
    span.textContent = text;
    return span;
  }

  private setText(key: string, node: HTMLElement, value: string): void {
    if (this.last.get(key) === value) return;
    this.last.set(key, value);
    node.textContent = value;
  }

  private setStyle(key: string, node: HTMLElement, prop: string, value: string): void {
    const k = `${key}:${prop}`;
    if (this.last.get(k) === value) return;
    this.last.set(k, value);
    node.style.setProperty(prop, value);
  }

  private setHidden(key: string, node: HTMLElement, hidden: boolean): void {
    if (this.last.get(key) === hidden) return;
    this.last.set(key, hidden);
    node.hidden = hidden;
  }

  showSplit(lapNumber: number, lapTimeMs: number, simTime: number): void {
    this.split.innerHTML = '';
    const title = el('div', 'hud-split-title');
    title.textContent = `LAP ${lapNumber} COMPLETE`;
    const time = el('div', 'hud-split-time');
    time.textContent = formatTime(lapTimeMs);
    this.split.append(title, time);
    this.split.classList.add('visible');
    this.splitHideAt = simTime + 2.6;
    this.last.delete('split-visible');
  }

  setLessonPanel(content: HTMLElement | null): void {
    this.lessonPanel.innerHTML = '';
    if (content) {
      this.lessonPanel.appendChild(content);
      this.lessonPanel.hidden = false;
    } else {
      this.lessonPanel.hidden = true;
    }
  }

  get lessonContainer(): HTMLDivElement {
    return this.lessonPanel;
  }

  setDebugText(text: string, visible: boolean): void {
    this.setHidden('debug-visible', this.debug, !visible);
    if (visible) this.setText('debug-text', this.debug, text);
  }

  update(
    telemetry: Telemetry,
    kind: RunKind,
    settings: Settings,
    sticksDisplay: HudStickDisplay,
    cameraMode: string,
    inputSourceNote: string
  ): void {
    if (kind !== this.currentKind) {
      this.currentKind = kind;
      this.last.clear();
    }
    this.setText('mode', this.modeValue, telemetry.mode.toUpperCase());
    const armed = telemetry.armed;
    this.setText('arm', this.armValue, armed ? 'ARMED' : 'DISARMED');
    if (this.last.get('armClass') !== armed) {
      this.last.set('armClass', armed);
      this.armBox.classList.toggle('armed', armed);
    }

    const signalMode = settings.video.signalMode ?? 'digital';
    if (this.root.dataset.signalMode !== signalMode) this.root.dataset.signalMode = signalMode;
    if (this.root.dataset.link !== telemetry.linkStatus) this.root.dataset.link = telemetry.linkStatus;
    const fpvActive =
      cameraMode === 'fpv' && settings.display.osd && telemetry.linkStatus !== 'lost';
    if (this.root.dataset.camera !== cameraMode) this.root.dataset.camera = cameraMode;
    this.setHidden('osd-hidden', this.osdBox, !settings.display.osd);
    this.setHidden('fpv-hidden', this.fpvOsd, !fpvActive);
    this.setHidden('video-loss-hidden', this.videoLoss, !telemetry.failsafe);
    const videoLossText = telemetry.returningHome
      ? 'NO VIDEO LINK — RETURNING HOME'
      : 'NO VIDEO LINK — FAILSAFE';
    if (this.videoLoss.textContent !== videoLossText) this.videoLoss.textContent = videoLossText;
    if (fpvActive) {
      const lq = Math.round(telemetry.linkQuality * 100);
      const dist =
        telemetry.linkDistanceM >= 1000
          ? `${(telemetry.linkDistanceM / 1000).toFixed(2)} km`
          : `${Math.round(telemetry.linkDistanceM)} m`;
      const secs = Math.max(0, Math.floor(telemetry.simTime));
      const mm = String(Math.floor(secs / 60)).padStart(2, '0');
      const ss = String(secs % 60).padStart(2, '0');
      const warning =
        telemetry.linkStatus === 'lost'
          ? 'NO LINK'
          : telemetry.linkStatus === 'critical'
            ? 'LINK CRITICAL'
            : telemetry.linkStatus === 'weak'
              ? 'LINK WEAK'
              : !telemetry.linkLineOfSight
                ? telemetry.linkOccluderHits > 0
                  ? 'OBSTACLE BLOCKED'
                  : 'LOS BLOCKED'
                : '';
      this.setText('fpvLink', this.fpvLink, `LQ ${lq}%`);
      this.setText('fpvRssi', this.fpvRssi, `RSSI ${Math.round(telemetry.linkRssiDbm)}dBm`);
      this.setText('fpvDist', this.fpvDistance, `DIS ${dist}`);
      this.setText('fpvBattery', this.fpvBattery, `BAT ${telemetry.batteryVoltageV.toFixed(1)}V ${Math.round(telemetry.batteryPercent)}%`);
      this.setText('fpvTimer', this.fpvTimer, `T ${mm}:${ss}`);
      this.setText('fpvAlt', this.fpvAltitude, `ALT ${Math.max(0, telemetry.altitude).toFixed(1)} m`);
      this.setText('fpvSpeed', this.fpvSpeed, `SPD ${telemetry.speed.toFixed(1)} m/s`);
      this.setText('fpvThr', this.fpvThrottle, `THR ${Math.round(telemetry.throttle * 100)}%`);
      this.setText('fpvWarn', this.fpvWarning, warning);
      this.setHidden('fpvWarnHidden', this.fpvWarning, warning === '');
      const stateKey = `${telemetry.linkStatus}|${telemetry.linkLineOfSight}|${telemetry.linkOccluderHits > 0}`;
      if (this.last.get('fpvLinkState') !== stateKey) {
        this.last.set('fpvLinkState', stateKey);
        this.fpvOsd.dataset.link = telemetry.linkStatus;
        this.fpvOsd.dataset.los = telemetry.linkLineOfSight ? 'clear' : 'blocked';
        this.fpvWarning.dataset.level = telemetry.linkStatus;
      }
    }
    this.setText('throttle', this.throttleText, `${Math.round(telemetry.throttle * 100)}%`);
    this.setStyle('throttle', this.throttleFill, 'width', `${Math.round(telemetry.throttle * 100)}%`);
    this.setText('speed', this.speedText, `${telemetry.speed.toFixed(1)} m/s`);
    this.setText('altitude', this.altitudeText, `${Math.max(0, telemetry.altitude).toFixed(1)} m`);
    const isWing = telemetry.aircraftKind === 'wing';
    this.setHidden('airspeed-hidden', this.airspeedRow, !isWing);
    if (isWing) this.setText('airspeed', this.airspeedText, `${telemetry.airspeed.toFixed(1)} m/s`);
    this.setHidden('stall-hidden', this.stallRow, !telemetry.stalled);
    this.setText('camera', this.cameraText, cameraMode.toUpperCase());

    const isRace = kind === 'race' || kind === 'test';
    this.setHidden('race-hidden', this.racePanel, !isRace);
    if (isRace) {
      const total = telemetry.totalLaps || 1;
      this.setText('lap', this.lapText, `${Math.min(telemetry.lap, total)}/${total}`);
      this.setText('timer', this.timerText, formatTime(telemetry.raceElapsedMs));
      let nextStr = '—';
      if (telemetry.result) nextStr = 'FINISHED';
      else if (telemetry.nextGateIndex >= 0 && telemetry.nextGateDistance !== null) {
        nextStr = `GATE ${telemetry.nextGateIndex + 1} · ${telemetry.nextGateDistance.toFixed(1)} m`;
      }
      this.setText('nextgate', this.nextGateText, nextStr);
    }

    this.setHidden('hint-hidden', this.hint, !settings.display.hudHints);
    if (settings.display.hudHints) this.setText('hint', this.hint, inputSourceNote);

    this.setHidden('sticks-hidden', this.sticks, !settings.display.sticks);
    if (settings.display.sticks) {
      const r = Math.max(-1, Math.min(1, sticksDisplay.roll));
      const p = Math.max(-1, Math.min(1, sticksDisplay.pitch));
      const y = Math.max(-1, Math.min(1, sticksDisplay.yaw));
      const t = Math.max(0, Math.min(1, sticksDisplay.throttle));
      this.setStyle(
        'stickdot',
        this.stickDot,
        'transform',
        `translate(calc(-50% + ${(r * 26).toFixed(1)}px), calc(-50% - ${(p * 26).toFixed(1)}px))`
      );
      this.setStyle('thrfill', this.throttleBarFill, 'height', `${Math.round(t * 100)}%`);
      this.setStyle('yawdot', this.yawDot, 'transform', `translate(calc(-50% + ${(y * 30).toFixed(1)}px), -50%)`);
      this.setText('sticksource', this.stickSource, sticksDisplay.source.toUpperCase());
    }

    // Countdown / GO overlay and beep-independent text.
    const countdownStr =
      telemetry.phase === 'countdown' && telemetry.countdownRemaining > 0
        ? String(Math.ceil(telemetry.countdownRemaining))
        : telemetry.phase === 'running' && telemetry.simTime < this.goUntil
          ? 'GO'
          : '';
    this.setText('countdown', this.countdown, countdownStr);
    if (this.last.get('countdownVisible') !== (countdownStr !== '')) {
      this.last.set('countdownVisible', countdownStr !== '');
      this.countdown.classList.toggle('visible', countdownStr !== '');
    }

    const fadeOpacity = telemetry.crashFadeRemaining > 0 ? Math.min(0.88, (telemetry.crashFadeRemaining / 0.6) * 0.88) : 0;
    const fadeStr = fadeOpacity.toFixed(2);
    this.setStyle('fade', this.fade, 'opacity', fadeStr);
    this.setText(
      'fadeText',
      this.fade,
      telemetry.crashFadeRemaining > 0 ? 'CRASH — RESPAWNING' : ''
    );

    if (this.splitHideAt >= 0 && telemetry.simTime >= this.splitHideAt) {
      this.splitHideAt = -1;
      this.split.classList.remove('visible');
      this.last.delete('split-visible');
    }
  }

  setPrompt(text: string, tone: 'normal' | 'warning' | 'success' = 'normal'): void {
    this.setText('prompt', this.prompt, text);
    if (this.last.get('promptTone') !== tone) {
      this.last.set('promptTone', tone);
      this.prompt.dataset.tone = tone;
    }
    const visible = text !== '';
    if (this.last.get('promptVisible') !== visible) {
      this.last.set('promptVisible', visible);
      this.prompt.classList.toggle('visible', visible);
    }
  }

  noteGo(simTime: number): void {
    this.goUntil = simTime + 0.9;
  }

  updateMarker(input: GateMarkerInput | null, visible: boolean): void {
    if (!visible || !input) {
      this.setHidden('marker-hidden', this.marker, true);
      return;
    }
    this.setHidden('marker-hidden', this.marker, false);
    const margin = 42;
    const cx = input.width / 2;
    const cy = input.height / 2;
    let dx = input.x - cx;
    let dy = input.y - cy;
    if (input.behind) {
      dx = dx === 0 ? 0 : -dx * 4;
      dy = dy === 0 ? -1 : dy * 4;
    }
    let px = input.x;
    let py = input.y;
    const clampedX = Math.max(margin, Math.min(input.width - margin, px));
    const clampedY = Math.max(margin + 70, Math.min(input.height - margin - 70, py));
    if (input.behind || clampedX !== px || clampedY !== py) {
      px = clampedX;
      py = clampedY;
    }
    const left = `${px.toFixed(1)}px`;
    const top = `${py.toFixed(1)}px`;
    this.setStyle('marker', this.marker, 'left', left);
    this.setStyle('marker', this.marker, 'top', top);
    const angle = input.behind ? Math.atan2(dy, dx) * (180 / Math.PI) + 90 : 0;
    this.setStyle('markerArrow', this.markerArrow, 'transform', `rotate(${angle.toFixed(1)}deg)`);
    this.setText('markerNum', this.markerNum, String(input.number));
    this.setText('markerDist', this.markerDist, `${input.distance.toFixed(0)} m`);
  }

  destroy(): void {
    this.root.remove();
  }
}

export { formatTime };
