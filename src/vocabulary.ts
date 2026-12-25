import { predicateIri, sparqlValue } from "./worlds";

const wazooNamespace = "https://schema.wazoo.dev/";
/** schemaNamespaces are the two spellings of schema.org, the preferred one first. */
const schemaNamespaces = ["https://schema.org/", "http://schema.org/"];
/** kitThingPrefix starts the IRI of every item and dataset. */
const kitThingPrefix = predicateIri("world") + "/";

type SharedTerm = {
  /** iris are the replacements of the kit's own predicate, preferred first. */
  iris: string[];
  /**
   * accepts is a SPARQL condition that a value the kit wrote always meets. Apps
   * use these predicates for facts of their own, which must be left alone.
   */
  accepts?: (variable: string) => string;
};

const schema = (name: string) =>
  schemaNamespaces.map((namespace) => namespace + name);
/** isKitValue holds for what `sparqlValue` writes: no blank node or language. */
const isKitValue = (variable: string) =>
  `!isBlank(${variable}) && COALESCE(LANG(${variable}), "") = ""`;
const isKitThing = (variable: string) =>
  `STRSTARTS(STR(${variable}), "${kitThingPrefix}")`;

/**
 * sharedTerms maps a field of an item to its term in the shared vocabulary,
 * https://schema.wazoo.dev/. The kit writes these, and still reads its own older
 * predicates. A field that is not here belongs to the app and has only
 * `predicateIri(field)`.
 */
const sharedTerms = new Map<string, SharedTerm>([
  ["inDataset", { iris: schema("isPartOf"), accepts: isKitThing }],
  ["parent", { iris: schema("parentItem"), accepts: isKitThing }],
  ["title", { iris: schema("name"), accepts: isKitValue }],
  ["completed", { iris: [`${wazooNamespace}completed`] }],
  [
    "orderIndex",
    { iris: schema("position"), accepts: (v) => `isNumeric(${v})` },
  ],
  ["value", { iris: schema("value"), accepts: isKitValue }],
  ["createdAt", { iris: schema("dateCreated"), accepts: isKitValue }],
]);

/** itemFields are the fields that an item of a list is read with. */
export const itemFields = ["title", "completed", "orderIndex", "value"];

/** sharedIris returns the shared predicates of a field, preferred first. */
export const sharedIris = (field: string) => sharedTerms.get(field)?.iris ?? [];

/** MAX_FACTS_PER_ITEM is how many rows sharedFactsQuery gives for one item. */
export const MAX_FACTS_PER_ITEM = ["inDataset", ...itemFields].flatMap(
  sharedIris,
).length;

/** fieldIris returns every predicate a field is stored under, the kit's own first. */
export function fieldIris(field: string): string[] {
  return [predicateIri(field), ...sharedIris(field)];
}

/** writeField returns the fact that stores a field, in the one form the kit writes. */
export function writeField(subject: string, field: string, value: unknown) {
  const iri = sharedIris(field)[0] ?? predicateIri(field);
  return `${subject} <${iri}> ${sparqlValue(field === "orderIndex" ? position(value) : value)} .`;
}

/** position is a finite number, because the kit ignores any other `schema:position`. */
function position(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

/** optionalFact matches one stored form of a field, and only the kit's facts. */
function optionalFact(
  subject: string,
  field: string,
  iri: string,
  variable: string,
) {
  const accepts =
    iri === predicateIri(field) ? undefined : sharedTerms.get(field)?.accepts;
  const filter = accepts ? ` FILTER(${accepts(variable)})` : "";
  return `OPTIONAL { ${subject} <${iri}> ${variable}${filter} }`;
}

/**
 * readField binds the variable to the field's value, if it has one. Each OPTIONAL
 * only fills a variable that is still unbound, so the kit's own predicate wins.
 *
 * It has to win although the kit no longer writes it. A write clears every form,
 * so an item has a field in both only if a version up to 0.1.2, which knows just
 * the kit's own terms, wrote it last, or if an app stored a shared fact of its own
 * on the item. Either way the kit's own term holds the field.
 */
export function readField(subject: string, field: string, variable: string) {
  return fieldIris(field)
    .map((iri) => optionalFact(subject, field, iri, variable))
    .join(" ");
}

/** clearFields returns the DELETE template and WHERE pattern for every stored form. */
export function clearFields(subject: string, fields: string[]) {
  const forms = fields.flatMap((field) =>
    fieldIris(field).map((iri) => ({ field, iri })),
  );
  return {
    template: forms
      .map(({ iri }, index) => `${subject} <${iri}> ?old${index} .`)
      .join(" "),
    where: forms
      .map(({ field, iri }, index) =>
        optionalFact(subject, field, iri, `?old${index}`),
      )
      .join(" "),
  };
}

const iriList = (iris: string[], separator = " ") =>
  iris.map((iri) => `<${iri}>`).join(separator);

/** inList matches a subject in the list and under the parent, in any form. */
function inList(subject: string, dataset: string, parent: string) {
  return `VALUES ?inDataset { ${iriList(fieldIris("inDataset"))} } VALUES ?parent { ${iriList(fieldIris("parent"))} } ${subject} ?inDataset ${dataset} ; ?parent ${parent} .`;
}

/**
 * membersQuery finds the items of a list, with their facts in the kit's own
 * terms. The predicates of the list and the parent are variables with fixed
 * values, so a store looks up the list and the parent once each. The shared ones
 * only count on an item of the kit, whose IRI has the prefix.
 */
export function membersQuery(
  dataset: string,
  parent: string,
  itemPrefix: string,
) {
  const own = itemFields
    .map((field) => `OPTIONAL { ?id <${predicateIri(field)}> ?${field} }`)
    .join(" ");
  return `SELECT DISTINCT ?id ?inDataset ?title ?completed ?orderIndex ?value WHERE { ${inList("?id", dataset, parent)} FILTER(?inDataset = <${predicateIri("inDataset")}> || STRSTARTS(STR(?id), ${JSON.stringify(itemPrefix)})) ${own} } ORDER BY COALESCE(?orderIndex, 0)`;
}

/** itemQuery reads one item of a list, in every form, with the item fixed. */
export function itemQuery(subject: string, dataset: string, parent: string) {
  const fields = itemFields
    .map((field) => readField(subject, field, `?${field}`))
    .join(" ");
  return `SELECT DISTINCT ?title ?completed ?orderIndex ?value WHERE { ${inList(subject, dataset, parent)} ${fields} }`;
}

/**
 * sharedFactsQuery reads the shared terms of some items. Each branch names its
 * item, so a store looks it up by subject. ?item is its place in the batch. The
 * list is read again to see that the item is still in it.
 */
export function sharedFactsQuery(iris: string[], dataset: string) {
  const branches = iris
    .map(
      (iri, index) => `{ <${iri}> ?predicate ?fact BIND(${index} AS ?item) }`,
    )
    .join(" UNION ");
  const fields = itemFields.map((field) => {
    const accepts = sharedTerms.get(field)?.accepts;
    const terms = `?predicate IN (${iriList(sharedIris(field), ", ")})`;
    return accepts ? `(${terms} && ${accepts("?fact")})` : terms;
  });
  const list = `(?predicate IN (${iriList(sharedIris("inDataset"), ", ")}) && ?fact = ${dataset})`;
  return `SELECT ?item ?predicate ?fact WHERE { ${branches} FILTER(${[list, ...fields].join(" || ")}) }`;
}
