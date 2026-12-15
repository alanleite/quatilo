export function syntheticExit(status: number, unexpected: string): number {
  return status === 0 && unexpected !== "" ? 1 : status;
}
