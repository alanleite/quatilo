// Passes a request under /api/ to Studio (specs/008-studio-web/contracts/web.md):
// the path after /api with its query, the method, the body, `authorization`
// and `content-type`; Studio's status, `content-type` and body come back as a
// stream. The browser's abort signal goes with it, so a page that closes its
// updates stream closes the call to Studio.

const passed = ["authorization", "content-type"];

export function createProxy(studio: string) {
  const base = studio.replace(/\/+$/, "");
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api(?=\/|$)/, "") || "/";
    const headers = new Headers();
    for (const name of passed) {
      const value = request.headers.get(name);
      if (value !== null) headers.set(name, value);
    }
    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    try {
      if (
        request.method === "POST" &&
        /^\/artifacts\/[^/]+\/files$/.test(path)
      ) {
        const permission = await fetch(`${base}${path}`, {
          headers,
          signal: request.signal,
          redirect: "manual",
        });
        if (!permission.ok) return permission;
        await permission.body?.cancel();
      }
      let body: Uint8Array<ArrayBuffer> | undefined;
      if (hasBody && request.body) {
        const reader = request.body.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.byteLength;
          if (size > 10_100_000) {
            await reader.cancel();
            return Response.json(
              {
                error: {
                  code: "file-too-large",
                  message: "Request is too large",
                },
              },
              { status: 413 },
            );
          }
          chunks.push(part.value);
        }
        body = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) {
          body.set(chunk, offset);
          offset += chunk.byteLength;
        }
      }
      const answer = await fetch(`${base}${path}${url.search}`, {
        method: request.method,
        headers,
        ...(body ? { body } : {}),
        signal: request.signal,
        redirect: "manual",
      });
      const out = new Headers({ "cache-control": "no-store" });
      const type = answer.headers.get("content-type");
      if (type !== null) out.set("content-type", type);
      for (const name of ["content-disposition", "x-content-type-options"]) {
        const value = answer.headers.get(name);
        if (value !== null) out.set(name, value);
      }
      return new Response(answer.body, { status: answer.status, headers: out });
    } catch {
      return Response.json(
        { error: { code: "unreachable", message: "Studio does not answer" } },
        { status: 502 },
      );
    }
  };
}
