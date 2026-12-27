import { useEffect, useRef, useState } from 'react';
import {
  RadioTracker,
  type ConnectedDevice,
  type GamepadLike,
  type RadioStatus
} from '../input/RadioProfile';
import type { RadioProfile } from '../data/schemas';

export interface RadioStatusView {
  status: RadioStatus;
  deviceId: string | null;
  profile: RadioProfile | null;
  connectedDevices: ConnectedDevice[];
  profileName: string | null;
}

const INITIAL: RadioStatusView = {
  status: 'no-device',
  deviceId: null,
  profile: null,
  connectedDevices: [],
  profileName: null
};

export function readConnectedDevices(): ConnectedDevice[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return [];
  const pads = navigator.getGamepads();
  const seen = new Set<string>();
  const out: ConnectedDevice[] = [];
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (!p || p.connected === false) continue;
    if (!seen.has(p.id)) {
      seen.add(p.id);
      out.push({ id: p.id, label: p.id || `Gamepad ${i + 1}`, slot: i });
    }
  }
  return out;
}

/** Samples navigator.getGamepads() once per animation frame (no timers). */
export function useRadioStatus(profiles: RadioProfile[], selectedDeviceId: string | null): RadioStatusView {
  const [view, setView] = useState<RadioStatusView>(INITIAL);
  const profilesRef = useRef(profiles);
  const selectedRef = useRef(selectedDeviceId);
  profilesRef.current = profiles;
  selectedRef.current = selectedDeviceId;

  useEffect(() => {
    const tracker = new RadioTracker();
    let raf = 0;
    let last = performance.now();
    let lastKey = '';
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
      last = now;
      if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;
      const pads = navigator.getGamepads();
      const u = tracker.update(
        pads as unknown as ArrayLike<GamepadLike | null | undefined>,
        profilesRef.current,
        dt,
        selectedRef.current
      );
      const key = `${u.status}|${u.deviceId}|${u.profile?.updatedAt ?? ''}|${u.connectedDevices
        .map((d) => d.id)
        .join(',')}`;
      if (key !== lastKey) {
        lastKey = key;
        setView({
          status: u.status,
          deviceId: u.deviceId,
          profile: u.profile,
          connectedDevices: [...u.connectedDevices],
          profileName: u.profile?.name ?? null
        });
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return view;
}
