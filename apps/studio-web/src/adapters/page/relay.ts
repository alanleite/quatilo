// The fetch of a standalone page (specs/008-studio-web/contracts/web.md): a
// browser with no network queues each request here, and a driver outside the
// browser takes it, sends it to a real web app server and answers it, whole
// or in pieces for the updates stream.

export type RelayRequest = Readonly<{
  id: number;
  method: string;
  path: string;
  headers: Readonly<Record<string, string>>;
  body: string | null;
}>;

export type RelayControl = Readonly<{
  pending: () => readonly RelayRequest[];
  answer: (
    id: number,
    status: number,
    contentType: string,
    body: string,
  ) => void;
  open: (id: number, status: number, contentType: string) => void;
  push: (id: number, text: string) => void;
  end: (id: number) => void;
}>;

type Entry = {
  request: RelayRequest;
  taken: boolean;
  resolve: (response: Response) => void;
  stream: ReadableStreamDefaultController<Uint8Array> | null;
};

export function createRelay(): Readonly<{
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  control: RelayControl;
}> {
  let next = 0;
  const entries = new Map<number, Entry>();
  const encoder = new TextEncoder();

  const fetchFn = (input: string, init: RequestInit = {}) =>
    new Promise<Response>((resolve, reject) => {
      if (init.signal?.aborted) {
        reject(new DOMException("aborted", "AbortError"));
        return;
      }
      next += 1;
      const id = next;
      const headers = Object.fromEntries(new Headers(init.headers).entries());
      const body = typeof init.body === "string" ? init.body : null;
      entries.set(id, {
        request: {
          id,
          method: init.method ?? "GET",
          path: input,
          headers,
          body,
        },
        taken: false,
        resolve,
        stream: null,
      });
      init.signal?.addEventListener("abort", () => {
        const entry = entries.get(id);
        entries.delete(id);
        try {
          entry?.stream?.close();
        } catch {}
        reject(new DOMException("aborted", "AbortError"));
      });
    });

  const control: RelayControl = {
    pending: () => {
      const waiting = [...entries.values()].filter((e) => !e.taken);
      for (const e of waiting) e.taken = true;
      return waiting.map((e) => e.request);
    },
    answer: (id, status, contentType, body) => {
      const entry = entries.get(id);
      if (!entry) return;
      entries.delete(id);
      entry.resolve(
        new Response([101, 204, 205, 304].includes(status) ? null : body, {
          status,
          headers: { "content-type": contentType },
        }),
      );
    },
    open: (id, status, contentType) => {
      const entry = entries.get(id);
      if (!entry) return;
      const body = new ReadableStream<Uint8Array>({
        start: (controller) => {
          entry.stream = controller;
        },
      });
      entry.resolve(
        new Response(body, {
          status,
          headers: { "content-type": contentType },
        }),
      );
    },
    push: (id, text) => entries.get(id)?.stream?.enqueue(encoder.encode(text)),
    end: (id) => {
      const entry = entries.get(id);
      entries.delete(id);
      try {
        entry?.stream?.close();
      } catch {}
    },
  };
  return { fetch: fetchFn, control };
}
