import { predicateIri } from "./worlds";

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
 * https://schema.wazoo.dev/. The kit reads these and does not write them yet. A
 * field that is not here belongs to the app and has only `predicateIri(field)`.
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

/** fieldIris returns every predicate a field is stored under, the kit's own first. */
export function fieldIris(field: string): string[] {
  return [predicateIri(field), ...(sharedTerms.get(field)?.iris ?? [])];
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

/**
 * memberPattern binds ?id to the items of a list. The predicates are variables
 * with fixed values, so a store looks up the list and the parent once each. The
 * shared predicates only count on an item of the kit, whose IRI has the prefix.
 */
export function memberPattern(
  dataset: string,
  parent: string,
  itemPrefix: string,
) {
  const values = (field: string) =>
    fieldIris(field)
      .map((iri) => `<${iri}>`)
      .join(" ");
  return `VALUES ?inDataset { ${values("inDataset")} } VALUES ?parent { ${values("parent")} } ?id ?inDataset ${dataset} ; ?parent ${parent} . FILTER(?inDataset = <${predicateIri("inDataset")}> || STRSTARTS(STR(?id), ${JSON.stringify(itemPrefix)}))`;
}
