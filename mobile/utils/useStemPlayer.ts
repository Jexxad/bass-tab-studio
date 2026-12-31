import { Audio, InterruptionModeAndroid, type AVPlaybackStatus } from 'expo-av';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { errorText } from './api';
import { STEMS, type Stem } from './offlineCache';

export type Mix = Record<Stem, number>;

const DRIFT_LIMIT_S = 0.04;
const DRIFT_CHECK_MS = 1000;
/** Status reports jitter by a few ms; smaller disagreements with the running clock are ignored. */
const JITTER_S = 0.03;

interface Options {
  /** Null while the song is still loading. */
  sources: Record<Stem, string> | null;
  rate: number;
  mix: Mix;
  /** Audio seconds. */
  loop: { start: number; end: number } | null;
  /** Called on every animation frame while playing, and after every seek. */
  onTick: (seconds: number) => void;
}

const now = () => performance.now() / 1000;

/** Plays the three stems in lockstep. The full mix is the clock even when it is muted. */
export function useStemPlayer({ sources, rate, mix, loop, onTick }: Options) {
  const [ready, setReady] = useState(false);
  const [playing, setPlayingState] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const sounds = useRef<Audio.Sound[] | null>(null);
  const anchor = useRef({ position: 0, at: 0 });
  const seekTarget = useRef<number | null>(null);
  const seekRun = useRef<Promise<void> | null>(null);
  const playingRef = useRef(false);
  const duration = useRef(0);
  const live = useRef({ rate, mix, loop, onTick });
  live.current = { rate, mix, loop, onTick };

  const setPlaying = useCallback((value: boolean) => {
    playingRef.current = value;
    setPlayingState(value);
  }, []);

  const position = useCallback(() => {
    const { position: p, at } = anchor.current;
    if (!playingRef.current || seekTarget.current !== null) return p;
    const t = p + (now() - at) * live.current.rate;
    return duration.current ? Math.min(t, duration.current) : t;
  }, []);

  const onStatus = useCallback((status: AVPlaybackStatus) => {
    if (!status.isLoaded) {
      if (status.error) {
        setPlaying(false);
        setError(`Playback stopped: ${status.error}`);
      }
      return;
    }
    if (status.didJustFinish) {
      anchor.current = { position: duration.current, at: now() };
      setPlaying(false);
      sounds.current?.forEach((x) => x.pauseAsync().catch(() => {}));
      return;
    }
    // Reports from before a seek landed, or while buffering, would drag the clock backwards.
    if (!playingRef.current || seekTarget.current !== null) return;
    const reported = status.positionMillis / 1000;
    if (!status.isPlaying || Math.abs(reported - position()) > JITTER_S) anchor.current = { position: reported, at: now() };
  }, [position, setPlaying]);

  const { fullMix, bassStem, noBassMix } = sources ?? {};
  useEffect(() => {
    if (!fullMix || !bassStem || !noBassMix) return;
    let disposed = false;
    const loaded: Audio.Sound[] = [];
    setReady(false);
    setError(null);
    (async () => {
      await Audio.setAudioModeAsync({
        staysActiveInBackground: false,
        interruptionModeAndroid: InterruptionModeAndroid.DoNotMix,
        shouldDuckAndroid: false,
      });
      const uris: Record<Stem, string> = { fullMix, bassStem, noBassMix };
      const results = await Promise.allSettled(
        STEMS.map((stem) =>
          Audio.Sound.createAsync({ uri: uris[stem] }, {
            volume: live.current.mix[stem],
            rate: live.current.rate,
            shouldCorrectPitch: true,
            pitchCorrectionQuality: Audio.PitchCorrectionQuality.High,
            progressUpdateIntervalMillis: stem === 'fullMix' ? 100 : 1000,
            positionMillis: anchor.current.position * 1000,
          }),
        ),
      );
      for (const r of results) if (r.status === 'fulfilled') loaded.push(r.value.sound);
      const failure = results.find((r) => r.status === 'rejected');
      if (failure || disposed) {
        loaded.forEach((x) => x.unloadAsync().catch(() => {}));
        if (failure) throw failure.reason;
        return;
      }
      const master = (results[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof Audio.Sound.createAsync>>>).value;
      if (master.status.isLoaded) duration.current = (master.status.durationMillis ?? 0) / 1000;
      master.sound.setOnPlaybackStatusUpdate(onStatus);
      sounds.current = loaded;
      // The mix or speed may have changed while loading.
      await Promise.all(loaded.map((x, i) => x.setStatusAsync({ volume: live.current.mix[STEMS[i]], rate: live.current.rate, shouldCorrectPitch: true })));
      if (!disposed) setReady(true);
    })().catch((e) => !disposed && setError(errorText(e)));
    return () => {
      disposed = true;
      const mine = sounds.current;
      sounds.current = null;
      setPlaying(false);
      mine?.forEach((x) => {
        x.setOnPlaybackStatusUpdate(null);
        x.unloadAsync().catch(() => {});
      });
    };
  }, [fullMix, bassStem, noBassMix, attempt, onStatus, setPlaying]);

  const pause = useCallback(async () => {
    anchor.current = { position: position(), at: now() };
    setPlaying(false);
    await Promise.all((sounds.current ?? []).map((x) => x.pauseAsync())).catch(() => {});
  }, [position, setPlaying]);

  /** The latest target wins; seeks requested while one is running collapse into one more. */
  const seek = useCallback((seconds: number) => {
    const target = Math.max(0, duration.current ? Math.min(seconds, duration.current - 0.05) : seconds);
    seekTarget.current = target;
    anchor.current = { position: target, at: now() };
    live.current.onTick(target);
    seekRun.current ??= (async () => {
      try {
        let done: number | null = null;
        while (seekTarget.current !== null && seekTarget.current !== done) {
          done = seekTarget.current;
          const ms = done * 1000;
          await Promise.all((sounds.current ?? []).map((x) => x.setPositionAsync(ms)));
        }
      } catch (e) {
        setError(`Could not move the playhead: ${errorText(e)}`);
      } finally {
        anchor.current.at = now();
        seekTarget.current = null;
        seekRun.current = null;
      }
    })();
    return seekRun.current;
  }, []);

  const play = useCallback(async () => {
    const all = sounds.current;
    if (!all) return;
    const { loop: l } = live.current;
    const p = position();
    if (l && (p < l.start || p >= l.end)) await seek(l.start);
    else if (duration.current && p >= duration.current - 0.1) await seek(0);
    else if (seekRun.current) await seekRun.current;
    try {
      const positionMillis = anchor.current.position * 1000;
      anchor.current.at = now();
      setPlaying(true);
      await Promise.all(all.map((x) => x.setStatusAsync({ shouldPlay: true, positionMillis })));
    } catch (e) {
      setPlaying(false);
      setError(`Could not start playback: ${errorText(e)}`);
    }
  }, [position, seek, setPlaying]);

  useEffect(() => {
    anchor.current = { position: position(), at: now() };
    sounds.current?.forEach((x) => x.setRateAsync(rate, true, Audio.PitchCorrectionQuality.High).catch(() => {}));
  }, [rate, position]);

  const { fullMix: v0, bassStem: v1, noBassMix: v2 } = mix;
  useEffect(() => {
    [v0, v1, v2].forEach((v, i) => sounds.current?.[i].setVolumeAsync(v).catch(() => {}));
  }, [v0, v1, v2]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const t = position();
      const l = live.current.loop;
      if (l && t >= l.end && seekTarget.current === null) seek(l.start);
      else live.current.onTick(t);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    // A seek lands late by an amount that depends on the device, so each correction also learns the lag.
    const lead = [0, 0, 0];
    const drift = setInterval(async () => {
      const all = sounds.current;
      if (!all || seekTarget.current !== null) return;
      try {
        const [master, ...followers] = await Promise.all(all.map((x) => x.getStatusAsync()));
        if (!playingRef.current || seekTarget.current !== null || !master.isLoaded || !master.isPlaying) return;
        followers.forEach((f, j) => {
          if (!f.isLoaded || !f.isPlaying) return;
          const off = (f.positionMillis - master.positionMillis) / 1000;
          if (Math.abs(off) <= DRIFT_LIMIT_S) return;
          if (Math.abs(off) < 0.5) lead[j + 1] = Math.min(0.5, Math.max(0, lead[j + 1] - off));
          all[j + 1].setPositionAsync(master.positionMillis + lead[j + 1] * 1000).catch(() => {});
        });
      } catch {
        // The sounds were unloaded mid-check; the effect cleanup is already running.
      }
    }, DRIFT_CHECK_MS);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(drift);
    };
  }, [playing, position, seek]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background' && playingRef.current) pause();
    });
    return () => sub.remove();
  }, [pause]);

  return { ready, playing, error, play, pause, seek, position, reload: useCallback(() => setAttempt((n) => n + 1), []) };
}
