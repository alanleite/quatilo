// `quatilo configure --studio-web off|on` (specs/097-studio-web-optional):
// turns an optional service of an installation off or on. The caller holds
// the installation lock and has verified the journal and service definitions.
import { defaults } from "../domain/command.ts";
import {
  addressFromArgs,
  type InstallationSettings,
  type OptionalProgram,
  type ServiceAddress,
  serviceAddress,
  withoutService,
  withService,
} from "../domain/installation-settings.ts";

type ServiceEntry = InstallationSettings["services"][number];

export type ConfigureServicePorts = Readonly<{
  /** Stops the service and turns off its automatic start. */
  stop: (entry: ServiceEntry) => Promise<boolean>;
  /** Replaces the installation's settings atomically. */
  save: (settings: InstallationSettings) => Promise<void>;
  /** Removes the service's definition from the service manager. */
  remove: (entry: ServiceEntry) => Promise<boolean>;
  portFree: (port: number, host: string) => Promise<boolean>;
  /** The installed version validates the service with these arguments. */
  validate: (args: readonly string[]) => Promise<readonly string[]>;
  /** Writes the service's definition; a problem when it cannot, such as an existing file. */
  register: (
    args: readonly string[],
  ) => Promise<
    Readonly<{ entry: ServiceEntry }> | Readonly<{ problem: string }>
  >;
  /** Starts the service and turns on its automatic start. */
  start: (entry: ServiceEntry) => Promise<boolean>;
  /** Whether every recorded service of these settings is running and healthy. */
  healthy: (settings: InstallationSettings) => Promise<boolean>;
  report: (message: string) => void;
}>;

export type ConfigureServiceInput = Readonly<{
  settings: InstallationSettings;
  program: OptionalProgram;
  state: "on" | "off";
  /** The address the options give, each part optional. */
  host?: ServiceAddress["host"];
  port?: number;
  /** The registered service's arguments, read while verifying its definition. */
  registeredArgs?: readonly string[];
  /** Ports the address must not take: the installation's other ports. */
  reserved: readonly number[];
  workspace: string;
}>;

/** What differs between the optional services. */
const optional = {
  "studio-web": {
    label: "Studio web app",
    portOption: "--web-port",
    fallback: { host: defaults.webHost, port: defaults.webPort },
  },
} as const satisfies Record<
  OptionalProgram,
  Readonly<{ label: string; portOption: string; fallback: ServiceAddress }>
>;

/** The arguments the Studio web app serves with at an address, or null without Studio's address. */
function serviceArgs(
  settings: InstallationSettings,
  address: ServiceAddress,
  workspace: string,
): readonly string[] | null {
  return settings.studioUrl
    ? [
        "--studio",
        settings.studioUrl,
        "--host",
        address.host,
        "--port",
        String(address.port),
        "--workspace",
        workspace,
      ]
    : null;
}

export async function configureService(
  ports: ConfigureServicePorts,
  input: ConfigureServiceInput,
): Promise<0 | 1 | 2> {
  const { settings, program } = input;
  const { label, portOption, fallback } = optional[program];
  const recorded =
    serviceAddress(settings, program) ??
    (input.registeredArgs ? addressFromArgs(input.registeredArgs) : null);
  const current = settings.services.find((entry) => entry.program === program);

  if (input.state === "off") {
    if (!current) {
      ports.report(`The ${label} is already off; nothing changed`);
      return 0;
    }
    if (!recorded) {
      ports.report(
        `The ${label}'s address cannot be read from its service's arguments; nothing changed`,
      );
      return 2;
    }
    if (!(await ports.stop(current))) {
      ports.report(
        `The ${label} could not be stopped; the installation's settings are unchanged`,
      );
      return 1;
    }
    const next = withoutService(settings, program, recorded);
    await ports.save(next);
    if (!(await ports.remove(current))) {
      ports.report(
        `The ${label} is off, but its service definition ${current.definition ?? current.unit} could not be removed; remove it by hand`,
      );
      return 1;
    }
    if (!(await ports.healthy(next))) {
      ports.report(
        `The ${label} is off, but the other services are not healthy; check them`,
      );
      return 1;
    }
    ports.report(`The ${label} is off`);
    return 0;
  }

  const address: ServiceAddress = {
    host: input.host ?? recorded?.host ?? fallback.host,
    port: input.port ?? recorded?.port ?? fallback.port,
  };
  if (current) {
    if (
      recorded &&
      (recorded.host !== address.host || recorded.port !== address.port)
    ) {
      ports.report(
        `The ${label} is already on at ${recorded.host} port ${recorded.port}; to move it, turn it off and on again`,
      );
      return 2;
    }
    ports.report(`The ${label} is already on; nothing changed`);
    return 0;
  }
  if (input.reserved.includes(address.port)) {
    ports.report(
      `${portOption} must differ from the installation's other ports`,
    );
    return 2;
  }
  const args = serviceArgs(settings, address, input.workspace);
  if (!args) {
    ports.report(`The installation records no Studio address for the ${label}`);
    return 2;
  }
  if (!(await ports.portFree(address.port, address.host))) {
    ports.report(`port ${address.port} is in use on ${address.host}`);
    return 2;
  }
  const problems = await ports.validate(args);
  if (problems.length) {
    problems.forEach(ports.report);
    return 2;
  }
  const registered = await ports.register(args);
  if ("problem" in registered) {
    ports.report(registered.problem);
    return 2;
  }
  const next = withService(settings, { ...registered.entry, program }, address);
  await ports.save(next);
  if (!(await ports.start(registered.entry)) || !(await ports.healthy(next))) {
    ports.report(
      `The ${label} is on, but it did not start healthy; check its service, or turn it off and on again`,
    );
    return 1;
  }
  ports.report(
    `The ${label} is on at http://${address.host.includes(":") ? `[${address.host}]` : address.host}:${address.port}`,
  );
  return 0;
}
