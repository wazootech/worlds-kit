import {
  iriPattern,
  mergeFacts,
  missingFields,
  planBatches,
  readFacts,
  readMembers,
  type Member,
  type SharedFacts,
} from "./facts";
import { DEFAULT_POLL_INTERVAL_MS, subscribeToQuery } from "./subscribe";
import type {
  WorldsKitBinding,
  WorldsKitDataSource,
  WorldsKitSubscription,
} from "./types";
import { sharedFactsQuery } from "./vocabulary";

/** Up to this many batches are read at the normal pace, and more are read less often. */
const BATCHES_PER_POLL = 3;

/**
 * subscribeToList follows a list in two steps. The first query finds the items
 * by the list, which is fixed, with their facts in the kit's own terms. The
 * second reads the shared terms with each item fixed: a query for them over all
 * subjects would read every `schema:name` in the world.
 *
 * The two are not one snapshot. An item that is added in between comes with the
 * next result of the first query, and one deleted in between is left out if only
 * shared terms put it in the list. Otherwise it goes with the next result.
 */
export function subscribeToList(
  dataSource: WorldsKitDataSource,
  worldId: string,
  dataset: string,
  membersQuery: string,
  onRows: (rows: WorldsKitBinding[]) => void,
  onError: (error: Error) => void,
): WorldsKitSubscription {
  let members: Member[] = [];
  let facts: SharedFacts[] = [];
  let waiting = false;
  let plan: string | undefined;
  let stopFacts = () => {};
  const emit = () => onRows(mergeFacts(members, facts));

  const followFacts = (batches: string[][]) => {
    let active = true;
    const stops: WorldsKitSubscription[] = [];
    facts = [];
    waiting = true;
    const pollIntervalMs =
      DEFAULT_POLL_INTERVAL_MS *
      Math.max(1, Math.ceil(batches.length / BATCHES_PER_POLL));
    // One at a time, because Worlds API refuses requests that come together.
    const follow = (index: number) => {
      const batch = batches[index];
      if (!batch) {
        waiting = false;
        return emit();
      }
      const onFacts = (result: unknown) => {
        if (!active) return;
        const first = facts[index] === undefined;
        facts[index] = readFacts(result, batch);
        if (first) follow(index + 1);
        else if (!waiting) emit();
      };
      const query = sharedFactsQuery(batch, dataset);
      const options = { worldId, pollIntervalMs };
      const stop = subscribeToQuery(
        dataSource,
        query,
        onFacts,
        onError,
        options,
      );
      if (active) stops.push(stop);
      else stop();
    };
    stopFacts = () => {
      active = false;
      for (const stop of stops) stop();
    };
    follow(0);
  };

  const onMembers = (result: unknown) => {
    members = readMembers(result);
    const incomplete = members.filter(
      (member) =>
        iriPattern.test(member.iri) &&
        (member.shared || missingFields(member).length > 0),
    );
    // A change in what is missing needs new facts now, not at the next poll.
    const nextPlan = JSON.stringify(
      incomplete.map((member) => [
        member.iri,
        member.shared,
        missingFields(member),
      ]),
    );
    if (nextPlan === plan) {
      if (!waiting) emit();
      return;
    }
    plan = nextPlan;
    stopFacts();
    followFacts(
      planBatches(
        incomplete.map(({ iri }) => iri),
        dataset,
      ),
    );
  };

  const stopMembers = subscribeToQuery(
    dataSource,
    membersQuery,
    onMembers,
    onError,
    { worldId },
  );
  return () => {
    stopMembers();
    stopFacts();
  };
}
