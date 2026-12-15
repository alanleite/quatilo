import { constants, lstatSync, unlinkSync } from "node:fs";
import { lstat, open, realpath, stat, unlink } from "node:fs/promises";
import { createConnection, createServer, type Server } from "node:net";
import { basename, dirname, isAbsolute, join, parse } from "node:path";
import type { LocalControl } from "../ports";

const protocol = "quatilo-runner-control-v1";

async function safePath(path: string): Promise<string | null> {
  if (!isAbsolute(path) || basename(path) === "." || basename(path) === "..")
    return null;
  try {
    const folder = await realpath(dirname(path));
    const owner = process.getuid?.();
    const leaf = await stat(folder);
    if (
      !leaf.isDirectory() ||
      owner === undefined ||
      leaf.uid !== owner ||
      (leaf.mode & 0o077) !== 0
    )
      return null;
    for (let current = folder; ; current = dirname(current)) {
      const entry = await stat(current);
      if (entry.uid !== 0 && entry.uid !== owner) return null;
      if ((entry.mode & 0o022) !== 0 && (entry.mode & 0o1000) === 0)
        return null;
      if (current === parse(current).root) break;
    }
    return join(folder, basename(path));
  } catch {
    return null;
  }
}

export function createLocalControl(): LocalControl {
  let server: Server | null = null;
  let starting = false;
  let started: Promise<void> | null = null;
  return {
    async listen(path, stop, status) {
      if (server !== null || starting) return "unavailable";
      starting = true;
      let finishStart!: () => void;
      started = new Promise<void>((done) => {
        finishStart = done;
      });
      try {
        const safe = await safePath(path);
        if (safe === null) return "unavailable";
        try {
          const previous = await lstat(safe, { bigint: true });
          if (
            !previous.isSocket() ||
            previous.uid !== BigInt(process.getuid?.() ?? -1)
          )
            return "unavailable";
          const refused = await new Promise<boolean>((done) => {
            const socket = createConnection(safe);
            socket.setTimeout(1000, () => socket.destroy());
            socket.once("error", (error: NodeJS.ErrnoException) =>
              done(error.code === "ECONNREFUSED"),
            );
            socket.once("connect", () => socket.destroy());
            socket.once("close", () => done(false));
          });
          if (!refused) return "unavailable";
          const current = lstatSync(safe, { bigint: true });
          if (
            current.dev !== previous.dev ||
            current.ino !== previous.ino ||
            current.ctimeNs !== previous.ctimeNs
          )
            return "unavailable";
          unlinkSync(safe);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT")
            return "unavailable";
        }
        const candidate = createServer((socket) => {
          socket.setTimeout(1000, () => socket.destroy());
          let message = "";
          socket.on("error", () => socket.destroy());
          socket.on("data", (bytes) => {
            message += bytes.toString("utf8");
            if (message.length > 64) return socket.destroy();
            if (!message.endsWith("\n")) return;
            if (message === `${protocol} probe\n`)
              return socket.end(`${protocol} ready\n`);
            if (message === `${protocol} pid\n`)
              return socket.end(`${protocol} pid ${process.pid}\n`);
            if (message === `${protocol} status\n` && status) {
              try {
                return socket.end(`${protocol} ${status()}\n`);
              } catch {
                return socket.destroy();
              }
            }
            if (message === `${protocol} hold\n` && !status)
              return socket.destroy();
            if (message === `${protocol} hold\n`) {
              lstat(`${safe}.hold`)
                .then(() => {
                  stop("hold");
                  socket.end(`${protocol} draining\n`);
                })
                .catch(() => socket.destroy());
              return;
            }
            if (
              message === `${protocol} drain\n` ||
              message === `${protocol} force\n` ||
              message === `${protocol} hold\n`
            ) {
              try {
                const mode =
                  message === `${protocol} drain\n`
                    ? "drain"
                    : message === `${protocol} hold\n`
                      ? "hold"
                      : "force";
                stop(mode);
                return socket.end(
                  `${protocol} ${mode === "force" ? "cancelling" : "draining"}\n`,
                );
              } catch {
                return socket.destroy();
              }
            }
            socket.destroy();
          });
        });
        const listening = await new Promise<boolean>((done) => {
          candidate.once("error", () => done(false));
          candidate.listen(safe, () => done(true));
        });
        if (!listening) return "unavailable";
        server = candidate;
        return "listening";
      } finally {
        starting = false;
        finishStart();
        started = null;
      }
    },
    async request(path, action) {
      if (
        action !== "probe" &&
        action !== "drain" &&
        action !== "force" &&
        action !== "hold" &&
        action !== "status"
      )
        return "unavailable";
      const safe = await safePath(path);
      if (safe === null) return "unavailable";
      return new Promise((done) => {
        const socket = createConnection(safe);
        let response = "";
        let settled = false;
        const finish = (
          value:
            | "ready"
            | "draining"
            | "cancelling"
            | "active"
            | "drained"
            | "fenced"
            | "unavailable",
        ) => {
          if (settled) return;
          settled = true;
          socket.destroy();
          done(value);
        };
        socket.setTimeout(1000, () => finish("unavailable"));
        socket.on("error", () => finish("unavailable"));
        socket.on("connect", () => socket.write(`${protocol} ${action}\n`));
        socket.on("data", (bytes) => {
          response += bytes.toString("utf8");
          if (response.length > 64) return finish("unavailable");
          if (!response.endsWith("\n")) return;
          if (action === "probe" && response === `${protocol} ready\n`)
            return finish("ready");
          if (action === "drain" && response === `${protocol} draining\n`)
            return finish("draining");
          if (action === "hold" && response === `${protocol} draining\n`)
            return finish("draining");
          if (action === "status" && response === `${protocol} active\n`)
            return finish("active");
          if (action === "status" && response === `${protocol} drained\n`)
            return finish("drained");
          if (action === "status" && response === `${protocol} fenced\n`)
            return finish("fenced");
          if (action === "force" && response === `${protocol} cancelling\n`)
            return finish("cancelling");
          finish("unavailable");
        });
        socket.on("end", () => finish("unavailable"));
        socket.on("close", () => finish("unavailable"));
      });
    },
    async pid(path) {
      const safe = await safePath(path);
      if (safe === null) return null;
      return new Promise((done) => {
        const socket = createConnection(safe);
        let response = "";
        let settled = false;
        const finish = (value: number | null) => {
          if (settled) return;
          settled = true;
          socket.destroy();
          done(value);
        };
        socket.setTimeout(1000, () => finish(null));
        socket.on("error", () => finish(null));
        socket.on("connect", () => socket.write(`${protocol} pid\n`));
        socket.on("data", (bytes) => {
          response += bytes.toString("utf8");
          if (response.length > 64) return finish(null);
          if (!response.endsWith("\n")) return;
          const match = /^quatilo-runner-control-v1 pid ([1-9][0-9]*)\n$/.exec(
            response,
          );
          const pid = match ? Number(match[1]) : NaN;
          finish(Number.isSafeInteger(pid) ? pid : null);
        });
        socket.on("end", () => finish(null));
        socket.on("close", () => finish(null));
      });
    },
    async fence(path, request) {
      const safe = await safePath(path);
      if (safe === null) return "unavailable";
      const marker = `${safe}.hold`;
      if (request.action === "read") {
        try {
          await lstat(marker);
          return "held";
        } catch (error) {
          return (error as NodeJS.ErrnoException).code === "ENOENT"
            ? "clear"
            : "unavailable";
        }
      }
      if (!/^[0-9a-f]{64}$/.test(request.token)) return "unavailable";
      try {
        if (request.action === "acquire") {
          const file = await open(
            marker,
            constants.O_WRONLY |
              constants.O_CREAT |
              constants.O_EXCL |
              constants.O_NOFOLLOW,
            0o600,
          );
          try {
            await file.writeFile(request.token);
            await file.sync();
          } finally {
            await file.close();
          }
        } else {
          const file = await open(
            marker,
            constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
          );
          try {
            const info = await file.stat();
            if (
              !info.isFile() ||
              info.uid !== process.getuid?.() ||
              info.size !== 64
            )
              return "unavailable";
            if ((await file.readFile("utf8")) !== request.token)
              return "unavailable";
            if (request.action === "check") await file.sync();
          } finally {
            await file.close();
          }
          if (request.action === "release") await unlink(marker);
        }
        const folder = await open(
          dirname(marker),
          constants.O_RDONLY | constants.O_DIRECTORY,
        );
        try {
          await folder.sync();
        } finally {
          await folder.close();
        }
        return request.action === "release" ? "clear" : "held";
      } catch {
        return "unavailable";
      }
    },
    async close() {
      if (started) await started;
      const current = server;
      server = null;
      if (current)
        await new Promise<void>((done) => current.close(() => done()));
    },
  };
}
