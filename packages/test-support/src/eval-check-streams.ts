import type { Readable } from "node:stream";

export type CapturedStreams = {
  readonly stdout: string;
  readonly stderr: string;
  readonly stdoutTruncated: boolean;
  readonly stderrTruncated: boolean;
};

export type CappedCapture =
  | { readonly ok: true; readonly text: string; readonly truncated: boolean }
  | { readonly ok: false; readonly code: string };

export const emptyStreams: CapturedStreams = {
  stdout: "",
  stderr: "",
  stdoutTruncated: false,
  stderrTruncated: false,
};

export function errorCodeOf(error: unknown): string {
  const code: unknown = Reflect.get(Object(error), "code");
  return typeof code === "string" && code.length > 0 ? code : "UNKNOWN";
}

function utf8SequenceLength(leadByte: number): number {
  if ((leadByte & 0x80) === 0) return 1;
  if ((leadByte & 0xe0) === 0xc0) return 2;
  if ((leadByte & 0xf0) === 0xe0) return 3;
  if ((leadByte & 0xf8) === 0xf0) return 4;
  return 0;
}

function trimIncompleteUtf8(bytes: Buffer): Buffer {
  if (bytes.length === 0) return bytes;
  let leadIndex = bytes.length - 1;
  const minIndex = Math.max(0, bytes.length - 4);
  while (leadIndex > minIndex && ((bytes[leadIndex] ?? 0) & 0xc0) === 0x80) {
    leadIndex -= 1;
  }
  const expected = utf8SequenceLength(bytes[leadIndex] ?? 0);
  if (expected === 0) return bytes.subarray(0, leadIndex);
  return bytes.length - leadIndex < expected
    ? bytes.subarray(0, leadIndex)
    : bytes;
}

function createLineObserver(onLine?: (line: string) => void): {
  readonly push: (chunk: Buffer) => void;
  readonly flush: (options: { readonly truncated: boolean }) => void;
} {
  if (onLine === undefined) return { push: () => {}, flush: () => {} };
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let pending = "";
  const emitLines = (text: string): void => {
    pending += text;
    let newlineIndex = pending.indexOf("\n");
    while (newlineIndex >= 0) {
      onLine(pending.slice(0, newlineIndex).replace(/\r$/, ""));
      pending = pending.slice(newlineIndex + 1);
      newlineIndex = pending.indexOf("\n");
    }
  };
  return {
    push: (chunk) => emitLines(decoder.decode(chunk, { stream: true })),
    flush: ({ truncated }) => {
      if (!truncated) emitLines(decoder.decode());
      if (pending.length > 0) {
        onLine(pending.replace(/\r$/, ""));
        pending = "";
      }
    },
  };
}

export function captureStream(
  stream: Readable,
  maxBytes: number,
  onLine?: (line: string) => void,
): Promise<CappedCapture> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let collected = 0;
    let truncated = false;
    let done = false;
    const observer = createLineObserver(onLine);
    const finish = (result: CappedCapture): void => {
      if (done) return;
      done = true;
      resolve(result);
    };

    stream.on("data", (chunk: Buffer | string) => {
      const bytes =
        typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      if (collected < maxBytes) {
        const remaining = maxBytes - collected;
        if (bytes.length <= remaining) {
          chunks.push(bytes);
          collected += bytes.length;
          observer.push(bytes);
        } else {
          const retained = bytes.subarray(0, remaining);
          chunks.push(retained);
          collected = maxBytes;
          truncated = true;
          observer.push(retained);
        }
      } else {
        truncated = true;
      }
    });

    stream.once("error", (error) => {
      finish({ ok: false, code: errorCodeOf(error) });
    });

    const complete = (): void => {
      observer.flush({ truncated });
      const joined = Buffer.concat(chunks);
      const validUtf8 = truncated ? trimIncompleteUtf8(joined) : joined;
      finish({ ok: true, text: validUtf8.toString("utf8"), truncated });
    };

    stream.once("end", complete);
    stream.once("close", complete);
  });
}
