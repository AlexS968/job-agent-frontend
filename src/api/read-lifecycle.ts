export type ReadState<T> = {data?: T; error?: string};

/** Only publish while this consumer still owns the request. */
export function runRead<T>(request: (signal: AbortSignal) => Promise<T>,
                           publish: (state: ReadState<T>) => void, describeError: (error: unknown) => string) {
  const controller = new AbortController();
  void request(controller.signal).then(data => {
    if (!controller.signal.aborted) publish({data});
  }).catch(error => {
    if (!controller.signal.aborted) publish({error:describeError(error)});
  });
  return () => controller.abort();
}
