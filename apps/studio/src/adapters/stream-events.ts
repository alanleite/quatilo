export async function sendEvents<T>(
  events: readonly T[],
  valid: () => Promise<boolean>,
  send: (event: T) => void,
): Promise<boolean> {
  for (const event of events) {
    if (!(await valid())) return false;
    send(event);
  }
  return true;
}
