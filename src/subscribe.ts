import type { WorldsKitDataSource, WorldsKitSubscription } from "./types";

/** DEFAULT_POLL_INTERVAL_MS is how often a subscription reads again. */
export const DEFAULT_POLL_INTERVAL_MS = 3000;

/** QueryOptions says which world to read, and how often if the source polls. */
export type QueryOptions = { worldId: string; pollIntervalMs?: number };

/**
 * subscribeToQuery follows the result of one query, or reads it once if the data
 * source can't subscribe. Nothing is reported after it is stopped.
 */
export function subscribeToQuery(
  dataSource: WorldsKitDataSource,
  sparql: string,
  onResult: (result: unknown) => void,
  onError: (error: Error) => void,
  options: QueryOptions,
): WorldsKitSubscription {
  if (dataSource.subscribe)
    return dataSource.subscribe(sparql, onResult, onError, options);
  let active = true;
  const controller = new AbortController();
  void dataSource
    .query(sparql, { worldId: options.worldId, signal: controller.signal })
    .then((result) => {
      if (active) onResult(result);
    })
    .catch((error) => {
      if (active && error.name !== "AbortError") onError(error);
    });
  return () => {
    active = false;
    controller.abort();
  };
}
