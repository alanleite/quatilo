import { counts } from "./rule.ts";

export function needsAction(
  input: Readonly<{
    state: "waiting" | "writing" | "open" | "failed" | "finished";
    requiredRoles: readonly string[];
    roles: readonly string[];
    reacted: boolean;
    actionAvailable: boolean;
  }>,
): boolean {
  if (input.state === "failed") return true;
  return (
    input.state === "open" &&
    input.actionAvailable &&
    !input.reacted &&
    counts({ minPeople: 1, roles: input.requiredRoles }, input.roles)
  );
}
