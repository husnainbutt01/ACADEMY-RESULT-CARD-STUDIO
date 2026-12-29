/**
 * Compact browser-native gzip + base64 compression for Daily Cloud Backup Snapshots.
 * Falls back cleanly to plain JSON if CompressionStream is unavailable.
 */

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function compressSnapshotJson(
  data: unknown
): Promise<{ encoding: 'gzip-b64' | 'json'; compressedPayload: string; sizeBytes: number }> {
  const json = JSON.stringify(data);
  const rawBytes = new TextEncoder().encode(json);

  if (typeof CompressionStream === 'function') {
    try {
      const stream = new Blob([rawBytes]).stream().pipeThrough(new CompressionStream('gzip'));
      const buf = await new Response(stream).arrayBuffer();
      const gzBytes = new Uint8Array(buf);
      const b64 = bytesToBase64(gzBytes);
      return {
        encoding: 'gzip-b64',
        compressedPayload: b64,
        sizeBytes: b64.length,
      };
    } catch {
      // Fallback to JSON if gzip fails on a specific browser
    }
  }

  return {
    encoding: 'json',
    compressedPayload: json,
    sizeBytes: rawBytes.length,
  };
}

export async function decompressSnapshotJson<T = unknown>(
  encoding: 'gzip-b64' | 'json',
  compressedPayload: string
): Promise<T> {
  if (encoding === 'gzip-b64') {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('Is browser mein gzip backup decompress supported nahi hai. Chrome/Edge try karein.');
    }
    const gzBytes = base64ToBytes(compressedPayload);
    const stream = new Blob([gzBytes.buffer as ArrayBuffer])
      .stream()
      .pipeThrough(new DecompressionStream('gzip'));
    const text = await new Response(stream).text();
    return JSON.parse(text) as T;
  }
  return JSON.parse(compressedPayload) as T;
}

export function formatSnapshotDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatSnapshotSizeKb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  return `${(bytes / 1024).toFixed(1)} KB`;
}
