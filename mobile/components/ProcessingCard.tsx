import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { useTabStore, type Job } from '@/store/useTabStore';
import { ApiError, errorText, getStatus } from '@/utils/api';
import { C } from '@/utils/theme';
import type { JobStage } from '@/utils/types';
import { Button, IconButton, s } from './ui';

const POLL_MS = 1500;
const STAGES = ['Get audio', 'AI bass isolation', 'Pitch and beat detection', 'Fretboard optimization'];
const STAGE_INDEX: Record<JobStage, number> = {
  queued: -1, downloading: 0, extracting: 0, separating: 1, transcribing: 2, solving: 3, completed: 4, failed: -1,
};

function StageRow({ label, state }: { label: string; state: 'done' | 'active' | 'waiting' }) {
  const pulse = useSharedValue(1);
  useEffect(() => {
    pulse.value = state === 'active' ? withRepeat(withTiming(0.35, { duration: 700 }), -1, true) : withTiming(1);
  }, [state, pulse]);
  const dot = useAnimatedStyle(() => ({ opacity: pulse.value }));
  return (
    <View style={[s.row, { minHeight: 26 }]}>
      <Animated.View style={dot}>
        <Ionicons
          name={state === 'done' ? 'checkmark-circle' : state === 'active' ? 'ellipse' : 'ellipse-outline'}
          size={16}
          color={state === 'waiting' ? C.line : C.mint}
        />
      </Animated.View>
      <Text style={{ color: state === 'waiting' ? C.dim : C.text, fontSize: 14, fontWeight: state === 'active' ? '600' : '400' }}>{label}</Text>
    </View>
  );
}

export function ProcessingCard({ job }: { job: Job }) {
  const updateJob = useTabStore((st) => st.updateJob);
  const removeJob = useTabStore((st) => st.removeJob);
  const completeJob = useTabStore((st) => st.completeJob);
  const [offlineNotice, setOfflineNotice] = useState(false);
  const jobRef = useRef(job);
  jobRef.current = job;

  const { status, progress, stepLabel } = job.status;
  const failed = status === 'failed';

  useEffect(() => {
    if (failed) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const fail = (message: string) => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      updateJob(job.id, { status: 'failed', progress: 0, stepLabel: message });
    };
    const poll = async () => {
      try {
        const next = await getStatus(job.backendUrl, job.id);
        if (stopped) return;
        setOfflineNotice(false);
        if (next.status === 'completed' && next.result) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          completeJob(jobRef.current, next.result).catch((e) => fail(errorText(e)));
          return;
        }
        if (next.status === 'failed') return fail(next.stepLabel);
        updateJob(job.id, next);
      } catch (e) {
        if (stopped) return;
        const code = e instanceof ApiError ? e.status : 0;
        if (code === 404) return fail('The server no longer has this job. Import the song again.');
        if (code === 422) return fail(errorText(e));
        setOfflineNotice(true);
      }
      timer = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [job.id, job.backendUrl, failed, updateJob, completeJob]);

  const fill = useSharedValue(progress);
  useEffect(() => {
    fill.value = withTiming(progress, { duration: 600 });
  }, [progress, fill]);
  const bar = useAnimatedStyle(() => ({ width: `${fill.value}%` }));

  const confirmStop = () =>
    Alert.alert('Stop following this import?', 'The transcription will not be added to your library.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Stop', style: 'destructive', onPress: () => removeJob(job.id) },
    ]);

  return (
    <View style={st.card}>
      <View style={s.row}>
        <Text style={st.title} numberOfLines={1}>{job.title}</Text>
        {!failed && <Text style={st.percent}>{Math.round(progress)}%</Text>}
        {!failed && <IconButton icon="close" label={`Stop following ${job.title}`} color={C.dim} onPress={confirmStop} />}
      </View>
      {failed ? (
        <>
          <Text style={[s.body, { color: C.danger }]} accessibilityLiveRegion="polite">{stepLabel}</Text>
          <Button label="Dismiss" onPress={() => removeJob(job.id)} />
        </>
      ) : (
        <>
          <View style={st.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(progress) }}>
            <Animated.View style={[st.fill, bar]} />
          </View>
          <View>
            {STAGES.map((label, i) => {
              const at = STAGE_INDEX[status];
              return <StageRow key={label} label={label} state={i < at ? 'done' : i === at ? 'active' : 'waiting'} />;
            })}
          </View>
          <Text style={[s.body, offlineNotice && { color: C.warn }]} accessibilityLiveRegion="polite">
            {offlineNotice ? "Can't reach the server. Still trying; the job carries on without the app." : stepLabel}
          </Text>
        </>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 16, gap: 12 },
  title: { color: C.text, fontSize: 16, fontWeight: '700', flex: 1 },
  percent: { color: C.mint, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  track: { height: 6, borderRadius: 3, backgroundColor: C.raised, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: C.mint },
});
