import { useAssets } from 'expo-asset';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

const PDF_TIMEOUT_MS = 30_000;

type PageMessage =
  | { type: 'loaded' | 'rendered' }
  | { type: 'press'; slot: number; string: number | null }
  | { type: 'pdf'; id: number; html?: string; error?: string }
  | { type: 'error'; message: string };

interface Props {
  alphaTex: string;
  /** Absolute sixteenth-note slot. */
  selectedSlot: number | null;
  loop: { start: number; end: number } | null;
  onReady?(): void;
  /** `string` is null when the tap hit a beat but no note. */
  onBeatPress(slot: number, string: number | null): void;
  onError(message: string): void;
}

export interface AlphaTabHandle {
  setPosition(slot: number, follow: boolean): void;
  exportPdfHtml(title: string, alphaTex: string): Promise<string>;
}

/** JSON as a JavaScript literal that stays safe inside a script, whatever a song title contains. */
function literal(value: unknown): string {
  return JSON.stringify(value).replace(/[<\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

export const AlphaTabWebView = forwardRef<AlphaTabHandle, Props>(function AlphaTabWebView(
  { alphaTex, selectedSlot, loop, onReady, onBeatPress, onError },
  ref,
) {
  const [assets, assetError] = useAssets([require('../assets/alphatab.html')]);
  const [loaded, setLoaded] = useState(false);
  const [generation, setGeneration] = useState(0);
  const web = useRef<WebView>(null);
  const ready = useRef(false);
  const pdf = useRef<{ id: number; resolve(html: string): void; reject(error: Error): void } | null>(null);
  const pdfId = useRef(0);

  const run = useCallback((code: string) => web.current?.injectJavaScript(`${code};true;`), []);

  useEffect(() => {
    if (assetError) onError(`Could not load the tab view: ${assetError.message}`);
  }, [assetError, onError]);
  useEffect(() => {
    if (loaded) run(`tab.load(${literal(alphaTex)})`);
  }, [loaded, alphaTex, run]);
  useEffect(() => {
    if (loaded) run(`tab.select(${literal(selectedSlot)})`);
  }, [loaded, selectedSlot, run]);
  const loopStart = loop?.start;
  const loopEnd = loop?.end;
  useEffect(() => {
    if (loaded) run(`tab.loop(${loopStart === undefined ? 'null' : `[${loopStart},${loopEnd}]`})`);
  }, [loaded, loopStart, loopEnd, run]);
  useEffect(() => () => pdf.current?.reject(new Error('The tab view was closed.')), []);

  useImperativeHandle(
    ref,
    () => ({
      setPosition: (slot, follow) => {
        if (ready.current) run(`tab.pos(${slot.toFixed(3)},${follow})`);
      },
      exportPdfHtml: (title, tex) =>
        new Promise<string>((resolve, reject) => {
          if (!ready.current) return reject(new Error('The tab is still loading.'));
          if (pdf.current) return reject(new Error('A PDF export is already running.'));
          const id = ++pdfId.current;
          const settle = <T,>(done: (value: T) => void) => (value: T) => {
            clearTimeout(timer);
            pdf.current = null;
            done(value);
          };
          pdf.current = { id, resolve: settle(resolve), reject: settle(reject) };
          const timer = setTimeout(() => pdf.current?.reject(new Error('The PDF export timed out.')), PDF_TIMEOUT_MS);
          run(`tab.pdf(${id},${literal(title)},${literal(tex)})`);
        }),
    }),
    [run],
  );

  const onMessage = (event: WebViewMessageEvent) => {
    const message = JSON.parse(event.nativeEvent.data) as PageMessage;
    switch (message.type) {
      case 'loaded':
        return setLoaded(true);
      case 'rendered':
        if (!ready.current) {
          ready.current = true;
          onReady?.();
        }
        return;
      case 'press':
        return onBeatPress(message.slot, message.string);
      case 'pdf':
        if (pdf.current?.id !== message.id) return;
        if (message.html) pdf.current.resolve(message.html);
        else pdf.current.reject(new Error(message.error ?? 'The PDF export failed.'));
        return;
      case 'error':
        return onError(message.message);
    }
  };

  const uri = assets?.[0].localUri;
  if (!uri) return <View style={styles.fill} />;
  return (
    <WebView
      key={generation}
      ref={web}
      source={{ uri }}
      style={styles.fill}
      originWhitelist={['*']}
      allowFileAccess
      setSupportMultipleWindows={false}
      onShouldStartLoadWithRequest={(request) => request.url === uri}
      onMessage={onMessage}
      onError={(event) => onError(event.nativeEvent.description)}
      // Android kills web renderers under memory pressure; a new key mounts a fresh one.
      onRenderProcessGone={() => {
        ready.current = false;
        pdf.current?.reject(new Error('The tab view restarted.'));
        setLoaded(false);
        setGeneration((n) => n + 1);
      }}
    />
  );
});

const styles = StyleSheet.create({ fill: { flex: 1, backgroundColor: '#0B0D12' } });
