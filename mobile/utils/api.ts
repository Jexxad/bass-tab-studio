import * as FileSystem from 'expo-file-system/legacy';
import * as Network from 'expo-network';

import { findFirst, nearbyHosts } from './findServer';
import type { JobStatus, Transcription, Tuning } from './types';

export class ApiError extends Error {
  /** HTTP status, or 0 when the server never answered. */
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Accepts what people type ("192.168.1.20:8000/") and returns a clean origin, or null. */
export function normalizeServerUrl(input: string): string | null {
  const text = input.trim().replace(/\/+$/, '');
  const url = /^https?:\/\//i.test(text) ? text : `http://${text}`;
  return /^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/i.test(url) ? url : null;
}

export const resolveUrl = (base: string, path: string) =>
  /^https?:\/\//i.test(path) ? path : `${base}${path.startsWith('/') ? '' : '/'}${path}`;

function failure(status: number, body: string): ApiError {
  let detail = '';
  try {
    const parsed = JSON.parse(body)?.detail;
    detail = typeof parsed === 'string' ? parsed : (parsed?.[0]?.msg ?? '');
  } catch {
    // Not JSON: a proxy error page. The status code is all we can show.
  }
  return new ApiError(status, detail || `The server answered with error ${status}.`);
}

function parse<T>(body: string): T {
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new ApiError(0, 'That address answered, but not like a Bass Tab Studio server. Check the server URL.');
  }
}

async function send(url: string, init: RequestInit = {}, timeoutMs = 20_000): Promise<Response> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: abort.signal });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check that it is running and on the same network.");
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw failure(response.status, await response.text().catch(() => ''));
  return response;
}

const jsonPost = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

function jobId(body: string): string {
  const id = parse<{ job_id?: string }>(body).job_id;
  if (!id) throw new ApiError(0, 'The server accepted the import but returned no job id.');
  return id;
}

// A Modal container can take most of a minute to cold start, hence the long timeouts.
export async function pingServer(base: string, timeoutMs = 60_000): Promise<{ gpu: boolean }> {
  const health = parse<{ status?: string; gpu?: boolean }>(await (await send(`${base}/health`, {}, timeoutMs)).text());
  if (health.status !== 'ok' || typeof health.gpu !== 'boolean') throw new ApiError(0, 'That address is not a Bass Tab Studio server.');
  return { gpu: health.gpu };
}

/** Looks for the server on the phone's Wi-Fi, on the port the Windows app uses. */
export async function findServer(): Promise<{ url: string; gpu: boolean }> {
  const hosts = nearbyHosts(await Network.getIpAddressAsync());
  if (!hosts.length) throw new ApiError(0, 'This phone is not on a home Wi-Fi network. Connect to the same Wi-Fi as your PC, turn off any VPN and try again.');
  const found = await findFirst(hosts, async (host) => {
    const url = `http://${host}:8000`;
    return { url, ...(await pingServer(url, 2500)) };
  });
  if (!found) throw new ApiError(0, 'No server found. Check that Bass Tab Studio Server says Connected on your PC, that Windows allowed it through the firewall, and that both are on the same Wi-Fi.');
  return found;
}

export async function transcribeUrl(base: string, url: string, tuning: Tuning): Promise<string> {
  return jobId(await (await send(`${base}/api/transcribe-url`, jsonPost({ url, tuning }), 60_000)).text());
}

export async function transcribeFile(
  base: string,
  file: { uri: string; name: string; mimeType?: string },
  tuning: Tuning,
  onProgress: (fraction: number) => void,
): Promise<string> {
  const task = FileSystem.createUploadTask(
    `${base}/api/transcribe`,
    file.uri,
    {
      httpMethod: 'POST',
      uploadType: FileSystem.FileSystemUploadType.MULTIPART,
      fieldName: 'file',
      mimeType: file.mimeType,
      parameters: { tuning: JSON.stringify(tuning), title: file.name.replace(/\.[^.]+$/, '') },
    },
    (p) => p.totalBytesExpectedToSend > 0 && onProgress(p.totalBytesSent / p.totalBytesExpectedToSend),
  );
  const result = await task.uploadAsync().catch(() => null);
  if (!result) throw new ApiError(0, 'The upload was interrupted. Check the connection and try again.');
  if (result.status >= 400) throw failure(result.status, result.body);
  return jobId(result.body);
}

export async function getStatus(base: string, id: string): Promise<JobStatus> {
  const status = parse<JobStatus>(await (await send(`${base}/api/status/${id}`)).text());
  if (status.status === 'completed' && !(Array.isArray(status.result?.notes) && status.result.bpm > 0)) {
    throw new ApiError(422, 'The server finished but sent an unreadable transcription.');
  }
  return status;
}

/** Sends the song itself, not its id, so the file includes edits and tuning changes. Returns base64. */
export async function exportGp5(base: string, song: Transcription): Promise<string> {
  const blob = await (await send(`${base}/api/export/gp5`, jsonPost(song), 60_000)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new ApiError(0, 'The Guitar Pro file could not be read.'));
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(blob);
  });
}
