import { createHash } from "node:crypto";

export function relayName(scope: string, session: string): string {
  const hash = createHash("sha256")
    .update(`${scope}\0${session}`)
    .digest("hex");
  return `quatilo-synthetic-relay-${hash.slice(0, 24)}`;
}

export function sessionName(args: readonly string[]): string {
  const at = args.indexOf("--name");
  const name = args[at + 1];
  if (at < 0 || !name?.startsWith("quatilo-run-"))
    throw new Error("synthetic Runner session needs a container name");
  return name;
}

export function instrumentRun(
  args: readonly string[],
  originalImage: string,
  syntheticImage: string,
  network: string,
  log: string,
  scope: string,
): string[] {
  const isSession =
    args[0] === "run" && args.some((arg) => arg.startsWith("quatilo.run="));
  if (!isSession) return [...args];
  const image = args.indexOf(originalImage);
  if (image < 0 || args.includes("--network"))
    throw new Error("unexpected Runner session image or network");
  if (network === "" || !scope || !log.startsWith("/") || log.includes(","))
    throw new Error("invalid synthetic network or log mount");
  return [
    "run",
    "--network",
    network,
    "--label",
    `quatilo.synthetic.scope=${scope}`,
    "--mount",
    `type=bind,src=${log},dst=/run/synthetic/unexpected.log`,
    ...args.slice(1, image),
    syntheticImage,
    ...args.slice(image + 1),
  ];
}
