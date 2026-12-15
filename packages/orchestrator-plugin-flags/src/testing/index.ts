import { type State, transition } from "../domain/flags";

export function createFakeFlags(
  now: () => string,
  inventory?: readonly { flag: string; environment: string }[],
) {
  let state: State = [];
  return async (request: unknown) => {
    const result = transition(state, request, now(), inventory);
    state = result.state;
    return result.response;
  };
}
