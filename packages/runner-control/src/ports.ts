export type LocalControl = Readonly<{
  listen: (
    path: string,
    stop: (mode: "drain" | "force" | "hold") => void,
    status?: () => "active" | "drained" | "fenced",
  ) => Promise<"listening" | "unavailable">;
  request: (
    path: string,
    action: "probe" | "drain" | "force" | "hold" | "status",
  ) => Promise<
    | "ready"
    | "draining"
    | "cancelling"
    | "active"
    | "drained"
    | "fenced"
    | "unavailable"
  >;
  pid: (path: string) => Promise<number | null>;
  fence: (
    path: string,
    request:
      | Readonly<{ action: "read" }>
      | Readonly<{ action: "acquire" | "check" | "release"; token: string }>,
  ) => Promise<"held" | "clear" | "unavailable">;
  close: () => Promise<void>;
}>;
