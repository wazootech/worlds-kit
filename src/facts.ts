import type { WorldsKitBinding } from "./types";
import {
  itemFields,
  MAX_FACTS_PER_ITEM,
  sharedFactsQuery,
  sharedIris,
} from "./vocabulary";
import { bindingValue, queryBindings } from "./worlds";

/** Worlds API cuts a result off at 1,000 rows and refuses a query over 20,000 characters. */
const MAX_RESULT_ROWS = 1000;
const MAX_QUERY_LENGTH = 20_000;
/** BATCH_SIZE is the most items whose facts always fit in one result. */
export const BATCH_SIZE = Math.floor(MAX_RESULT_ROWS / MAX_FACTS_PER_ITEM);
/** iriPattern excludes blank nodes and what can't be written between < and >. */
export const iriPattern = /^[a-z][a-z\d+.-]*:[^\s<>"{}|\\^`]*$/i;

/** Member is an item of the list with the facts in the kit's own terms. */
export type Member = {
  iri: string;
  row: WorldsKitBinding;
  /** shared is true if only a shared term says that the item is in the list. */
  shared: boolean;
};
/** SharedFacts holds each item's values by predicate, for one batch. */
export type SharedFacts = Map<string, Map<string, unknown>>;

const text = (value: unknown) => String(bindingValue(value) ?? "");

/** readMembers returns each item once, with the first value of each field. */
export function readMembers(result: unknown): Member[] {
  const members = new Map<string, Member>();
  const sharedLists = sharedIris("inDataset");
  for (const row of queryBindings(result)) {
    const iri = text(row.id ?? row.item ?? row.subject);
    const shared = sharedLists.includes(text(row.inDataset));
    const known = members.get(iri);
    if (known) known.shared &&= shared;
    else members.set(iri, { iri, row, shared });
  }
  return [...members.values()];
}

/** missingFields returns the fields that the kit's own terms leave empty. */
export const missingFields = ({ row }: Member) =>
  itemFields.filter((field) => row[field] === undefined);

/** planBatches splits the items so that each query and its result fit the limits. */
export function planBatches(iris: string[], dataset: string): string[][] {
  const batches: string[][] = [];
  let batch: string[] = [];
  for (const iri of iris) {
    const next = [...batch, iri];
    const fits =
      next.length <= BATCH_SIZE &&
      sharedFactsQuery(next, dataset).length <= MAX_QUERY_LENGTH;
    if (!fits && batch.length > 0) batches.push(batch);
    batch = fits ? next : [iri];
  }
  return batch.length > 0 ? [...batches, batch] : batches;
}

/** readFacts reads the result of sharedFactsQuery for a batch. */
export function readFacts(result: unknown, batch: string[]): SharedFacts {
  const facts: SharedFacts = new Map();
  for (const row of queryBindings(result)) {
    const iri = batch[Number(text(row.item))];
    if (row.predicate === undefined || iri === undefined) continue;
    const values = facts.get(iri) ?? new Map<string, unknown>();
    const predicate = text(row.predicate);
    if (!values.has(predicate)) values.set(predicate, row.fact);
    facts.set(iri, values);
  }
  return facts;
}

/** mergeFacts fills the fields that the kit's own terms leave empty. */
export function mergeFacts(members: Member[], batches: SharedFacts[]) {
  const facts = new Map(batches.flatMap((batch) => [...batch]));
  const inList = ({ iri, shared }: Member) =>
    !shared ||
    sharedIris("inDataset").some((term) => facts.get(iri)?.has(term));
  return members.filter(inList).map((member) => {
    const row = { ...member.row };
    for (const field of missingFields(member)) {
      const values = facts.get(member.iri);
      const term = sharedIris(field).find((iri) => values?.has(iri));
      if (term) row[field] = values?.get(term);
    }
    return row;
  });
}
