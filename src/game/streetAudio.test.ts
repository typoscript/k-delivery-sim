import { describe, expect, it } from 'vitest';
import { StreetAudioTracker } from './streetAudio';

describe('StreetAudioTracker', () => {
  const base = {
    dt: 0.1,
    inCorridor: false,
    isRiding: true,
    x: 0,
    z: 0,
    heading: 0,
    speedMps: 10,
    onBridge: false,
    heavyVehicles: [],
    nearestSignalDist: 100,
    signalGreenAxis: null as 'ns' | 'ew' | null,
  };

  it('triggers bridge expansion-joint clunk on entering and leaving a bridge at speed', () => {
    const t = new StreetAudioTracker();
    expect(t.step(base).bridgeJointSpeed).toBeNull();
    // Enter bridge -> clunk!
    expect(t.step({ ...base, onBridge: true }).bridgeJointSpeed).toBe(10);
    // Stay on bridge -> silent
    expect(t.step({ ...base, onBridge: true }).bridgeJointSpeed).toBeNull();
    // Advance past cooldown, then exit bridge -> clunk!
    expect(t.step({ ...base, dt: 0.8, onBridge: true }).bridgeJointSpeed).toBeNull();
    expect(t.step({ ...base, onBridge: false }).bridgeJointSpeed).toBe(10);
  });

  it('triggers Doppler pass-by whoosh when a heavy vehicle sweeps close past, with per-vehicle cooldown', () => {
    const t = new StreetAudioTracker();
    const bus = { id: 1, x: 3.5, z: 0, heading: Math.PI, speed: 8 };
    const ev1 = t.step({ ...base, heavyVehicles: [bus] });
    expect(ev1.heavyPassIntensity).toBeGreaterThan(0.5);
    // Same bus immediately after -> on cooldown
    expect(t.step({ ...base, heavyVehicles: [bus] }).heavyPassIntensity).toBeNull();
    // Indoors -> always silent
    expect(t.step({ ...base, inCorridor: true, dt: 5, heavyVehicles: [bus] }).heavyPassIntensity).toBeNull();
  });

  it('plays Korean crosswalk bird / cricket chirp near green intersections when walking or slow', () => {
    const t = new StreetAudioTracker();
    const ev = t.step({ ...base, dt: 1.0, isRiding: false, speedMps: 0, nearestSignalDist: 12, signalGreenAxis: 'ns' });
    expect(ev.crosswalkChirp?.variant).toBe('bird');
    expect(ev.crosswalkChirp?.vol).toBeGreaterThan(0.4);
    const ev2 = t.step({ ...base, dt: 3.0, isRiding: false, speedMps: 0, nearestSignalDist: 10, signalGreenAxis: 'ew' });
    expect(ev2.crosswalkChirp?.variant).toBe('cricket');
  });
});
