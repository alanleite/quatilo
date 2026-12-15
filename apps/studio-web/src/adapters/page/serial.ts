// One line for a step's writes: a save started when a person leaves a field
// and the saves and reaction of a reaction plan run one after another, in the
// order they were asked, so an earlier save never lands after a later one.

export type Serial = <T>(task: () => Promise<T>) => Promise<T>;

export function createSerial(): Serial {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task, task);
    tail = run.catch(() => {});
    return run;
  };
}
