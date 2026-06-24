"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import WaveSurfer from "wavesurfer.js";
import { STEM_META } from "@/lib/stems";
import type { Stem, StemType } from "@/lib/types";

/**
 * Drives the multitrack stem player: one WaveSurfer instance per stem, all kept
 * in sync under a single transport.
 *
 * Sync model
 * ----------
 * The stems are co-recordings of the same song and (in the mock) the same exact
 * length, so they only ever drift if we let them play/seek independently. We
 * avoid that by:
 *   - designating the FIRST stem instance as the "leader" — it alone reports
 *     time/duration/finish, so we never juggle six clocks;
 *   - re-seeking every instance to the leader's time right before we `play()`,
 *     so a paused-then-resumed track can't fall behind;
 *   - routing every user seek (transport slider OR clicking any waveform)
 *     through `seekAll`, which sets the same time on all instances.
 *
 * Audibility (mute/solo/volume) is applied declaratively in an effect rather
 * than imperatively per click, so the rule stays in one place: see the
 * "audibility" effect below.
 */

/** Turn a hex color into an rgba string with the given alpha (for the unplayed
 *  portion of the waveform). Falls back to the hex itself if it isn't #rrggbb. */
function hexWithAlpha(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const int = parseInt(m[1], 16);
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export interface MultitrackPlayer {
  /** Ref-callback factory — `StemTrack` mounts its waveform container via this. */
  registerContainer: (type: StemType) => (el: HTMLDivElement | null) => void;
  isPlaying: boolean;
  togglePlay: () => void;
  /** Leader playhead position, in seconds. */
  currentTime: number;
  /** Total track length, in seconds (0 until ready). */
  duration: number;
  /** True once the leader instance has decoded and is ready to play. */
  ready: boolean;
  /** Seek all stems to `fraction` (0..1) of the duration. */
  seekFraction: (fraction: number) => void;
  volumes: Record<StemType, number>;
  setVolume: (type: StemType, v: number) => void;
  muted: Record<StemType, boolean>;
  toggleMute: (type: StemType) => void;
  /** The currently soloed stem, or null. */
  solo: StemType | null;
  toggleSolo: (type: StemType) => void;
  masterVolume: number;
  setMasterVolume: (v: number) => void;
}

function initialRecord<T>(value: T): Record<StemType, T> {
  return {
    vocals: value,
    drums: value,
    bass: value,
    guitar: value,
    piano: value,
    other: value,
  };
}

export function useMultitrackPlayer(stems: Stem[]): MultitrackPlayer {
  // Mounted DOM containers, keyed by stem type. Populated by ref callbacks
  // BEFORE the create-effect runs (refs fire during commit, effects after).
  const containersRef = useRef<Partial<Record<StemType, HTMLDivElement | null>>>({});
  // Live WaveSurfer instances, keyed by stem type. A ref (not state) because
  // these are imperative handles we never render directly.
  const instancesRef = useRef<Partial<Record<StemType, WaveSurfer>>>({});
  // The leader instance — the single source of truth for time/duration.
  const leaderRef = useRef<WaveSurfer | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [ready, setReady] = useState(false);

  const [volumes, setVolumes] = useState<Record<StemType, number>>(() => initialRecord(1));
  const [muted, setMuted] = useState<Record<StemType, boolean>>(() => initialRecord(false));
  const [solo, setSolo] = useState<StemType | null>(null);
  const [masterVolume, setMasterVolumeState] = useState(1);

  // Ref-mirrors of the mix state. The create-effect reads these to set initial
  // gains without listing the mix in its deps (which would needlessly destroy
  // and rebuild every instance on a volume tweak). The audibility effect below
  // is what actually drives gain changes after creation.
  const volumesRef = useRef(volumes);
  const mutedRef = useRef(muted);
  const soloRef = useRef(solo);
  const masterVolumeRef = useRef(masterVolume);
  volumesRef.current = volumes;
  mutedRef.current = muted;
  soloRef.current = solo;
  masterVolumeRef.current = masterVolume;

  const registerContainer = useCallback(
    (type: StemType) => (el: HTMLDivElement | null) => {
      containersRef.current[type] = el;
    },
    [],
  );

  // ---- create / destroy instances -------------------------------------
  // Re-runs whenever the stem set changes (e.g. song becomes ready and gains
  // its six urls). Runs only on the client, since it lives in an effect.
  useEffect(() => {
    const playable = stems.filter((s): s is Stem & { url: string } => Boolean(s.url));
    if (playable.length === 0) return;

    const instances: Partial<Record<StemType, WaveSurfer>> = {};
    let leader: WaveSurfer | null = null;
    // Each WaveSurfer `on(...)` returns its own unsubscribe; collect them all.
    const unsubs: Array<() => void> = [];

    for (const stem of playable) {
      const container = containersRef.current[stem.type];
      if (!container) continue; // defensive: container not mounted yet

      const color = STEM_META[stem.type].color;
      const ws = WaveSurfer.create({
        container,
        url: stem.url,
        height: 56,
        waveColor: hexWithAlpha(color, 0.35),
        progressColor: color,
        cursorColor: "#e2e8f0",
        normalize: true,
        dragToSeek: true,
      });
      instances[stem.type] = ws;

      // Apply the current mix to the freshly created instance up front, so it
      // honors any mute/solo/volume already set before (re)creation. The
      // audibility effect keeps these in sync on every subsequent change.
      const audible = soloRef.current
        ? stem.type === soloRef.current
        : !mutedRef.current[stem.type];
      ws.setVolume(audible ? volumesRef.current[stem.type] * masterVolumeRef.current : 0);

      // Clicking/dragging any waveform should move ALL stems together. v7's
      // `interaction` event hands us the new time directly.
      unsubs.push(
        ws.on("interaction", (newTime: number) => {
          for (const inst of Object.values(instances)) inst?.setTime(newTime);
          setCurrentTime(newTime);
        }),
      );

      // First playable stem becomes the leader / clock.
      if (!leader) {
        leader = ws;
        unsubs.push(
          ws.on("ready", () => {
            setDuration(ws.getDuration());
            setReady(true);
          }),
        );
        unsubs.push(ws.on("timeupdate", (t: number) => setCurrentTime(t)));
        unsubs.push(
          ws.on("finish", () => {
            // Stop everyone when the leader reaches the end.
            for (const inst of Object.values(instances)) inst?.pause();
            setIsPlaying(false);
          }),
        );
      }
    }

    instancesRef.current = instances;
    leaderRef.current = leader;

    return () => {
      for (const unsub of unsubs) unsub();
      for (const inst of Object.values(instances)) inst?.destroy();
      instancesRef.current = {};
      leaderRef.current = null;
      setReady(false);
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
    };
    // We key off the stem URLs: a new/changed set should rebuild instances.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stems.map((s) => `${s.type}:${s.url ?? ""}`).join("|")]);

  // ---- audibility rule -------------------------------------------------
  // Single place that maps {solo, muted, volumes, masterVolume} onto each
  // instance's gain. We use setVolume (not mute) so a stem's own volume is
  // preserved while it's silenced by solo/mute.
  useEffect(() => {
    for (const type of Object.keys(instancesRef.current) as StemType[]) {
      const ws = instancesRef.current[type];
      if (!ws) continue;
      const audible = solo ? type === solo : !muted[type];
      ws.setVolume(audible ? volumes[type] * masterVolume : 0);
    }
  }, [volumes, muted, solo, masterVolume]);

  // ---- transport -------------------------------------------------------
  const seekAll = useCallback((time: number) => {
    for (const inst of Object.values(instancesRef.current)) inst?.setTime(time);
    setCurrentTime(time);
  }, []);

  const seekFraction = useCallback(
    (fraction: number) => {
      const d = leaderRef.current?.getDuration() ?? duration;
      if (!d) return;
      const clamped = Math.max(0, Math.min(1, fraction));
      seekAll(clamped * d);
    },
    [duration, seekAll],
  );

  const togglePlay = useCallback(() => {
    const leader = leaderRef.current;
    if (!leader) return;
    const instances = Object.values(instancesRef.current).filter(Boolean) as WaveSurfer[];
    if (leader.isPlaying()) {
      for (const inst of instances) inst.pause();
      setIsPlaying(false);
    } else {
      // Resync every stem to the leader's clock before resuming, so a track
      // that paused a few ms early/late snaps back into alignment.
      const t = leader.getCurrentTime();
      for (const inst of instances) {
        inst.setTime(t);
        // play() returns a promise (autoplay gating); we don't need to await it
        // here — the click handler is already a user gesture.
        void inst.play();
      }
      setIsPlaying(true);
    }
  }, []);

  // ---- per-stem controls ----------------------------------------------
  const setVolume = useCallback((type: StemType, v: number) => {
    setVolumes((prev) => ({ ...prev, [type]: Math.max(0, Math.min(1, v)) }));
  }, []);

  const toggleMute = useCallback((type: StemType) => {
    setMuted((prev) => ({ ...prev, [type]: !prev[type] }));
  }, []);

  const toggleSolo = useCallback((type: StemType) => {
    // Clicking the already-soloed stem clears solo (back to mute-driven mix).
    setSolo((prev) => (prev === type ? null : type));
  }, []);

  const setMasterVolume = useCallback((v: number) => {
    setMasterVolumeState(Math.max(0, Math.min(1, v)));
  }, []);

  return {
    registerContainer,
    isPlaying,
    togglePlay,
    currentTime,
    duration,
    ready,
    seekFraction,
    volumes,
    setVolume,
    muted,
    toggleMute,
    solo,
    toggleSolo,
    masterVolume,
    setMasterVolume,
  };
}
