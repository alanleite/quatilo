// An in-memory machine: its free space, its systemd linger and what starts
// Docker at login.
import type { Machine } from "../ports.ts";

export type MachineScenario = Readonly<{
  systemd: boolean;
  lingering: readonly string[];
  dockerDesktop: boolean;
  colima: boolean;
}>;

export type FakeMachine = Readonly<{
  machine: Machine;
  state: {
    free: number | null;
    systemd: boolean;
    lingering: Set<string>;
    atLogin: ("docker-desktop" | "colima")[];
  };
}>;

export function createFakeMachine(
  scenario: MachineScenario = {
    systemd: true,
    lingering: [],
    dockerDesktop: false,
    colima: false,
  },
): FakeMachine {
  const state = {
    free: (100 * 1024 ** 3) as number | null,
    systemd: scenario.systemd,
    lingering: new Set(scenario.lingering),
    atLogin: [
      ...(scenario.dockerDesktop ? (["docker-desktop"] as const) : []),
      ...(scenario.colima ? (["colima"] as const) : []),
    ],
  };
  return {
    state,
    machine: {
      freeBytes: async () => state.free,
      linger: async (user) =>
        state.systemd ? state.lingering.has(user) : null,
      dockerAtLogin: async () => [...state.atLogin],
    },
  };
}
