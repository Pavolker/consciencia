import { z } from "zod";
import { getDb, resolveJoinColumn } from "../db.js";

export const RelationTypeSchema = z.enum([
  "cross_ref",
  "bib_ref",
  "subject",
  "person",
  "place",
  "foreign_term",
  "chronology",
  "subsection",
]);

export const TraverseGraphInputSchema = {
  start_node: z
    .union([
      z.string().min(1),
      z.object({
        type: z.enum(["experiment", "subject", "person", "place", "bib", "foreign_term", "chronology"]),
        id: z.union([z.number().int().positive(), z.string().min(1)]),
      }),
    ])
    .describe(
      "Nó inicial: ex. 'exp:42', 'subject:projeção', 'person:Waldo Vieira', ou objeto { type, id }."
    ),
  relation_types: z
    .array(RelationTypeSchema)
    .optional()
    .describe("Tipos de aresta a seguir (padrão: todos)."),
  max_hops: z.number().int().min(1).max(4).default(2).describe("Profundidade máxima de travessia (1-4)."),
};

type RelationType = z.infer<typeof RelationTypeSchema>;
type NodeType = "experiment" | "subject" | "person" | "place" | "bib" | "foreign_term" | "chronology";

interface GraphNode {
  key: string;
  type: NodeType;
  id: number;
  label: string;
  hop: number;
}

interface GraphEdge {
  from: string;
  to: string;
  relation: RelationType;
  meta?: string;
}

function resolveStartNode(input: z.infer<typeof TraverseGraphInputSchema.start_node>): GraphNode {
  const db = getDb();
  let nodeType: NodeType;
  let rawId: string | number;

  if (typeof input === "string") {
    const idx = input.indexOf(":");
    if (idx > 0) {
      const prefix = input.slice(0, idx).toLowerCase();
      const val = input.slice(idx + 1).trim();
      const map: Record<string, NodeType> = {
        exp: "experiment",
        experiment: "experiment",
        subject: "subject",
        assunto: "subject",
        person: "person",
        pessoa: "person",
        place: "place",
        lugar: "place",
        bib: "bib",
        foreign_term: "foreign_term",
        chronology: "chronology",
      };
      nodeType = map[prefix] || "experiment";
      rawId = /^\d+$/.test(val) ? Number(val) : val;
    } else if (/^\d+$/.test(input.trim())) {
      nodeType = "experiment";
      rawId = Number(input.trim());
    } else {
      nodeType = "subject";
      rawId = input.trim();
    }
  } else {
    nodeType = input.type;
    rawId = input.id;
  }

  switch (nodeType) {
    case "experiment": {
      const row =
        typeof rawId === "number"
          ? (db.prepare(`SELECT id, title FROM experiments WHERE id = ?`).get(rawId) as { id: number; title: string } | undefined)
          : (db.prepare(`SELECT id, title FROM experiments WHERE LOWER(title) LIKE LOWER(?) LIMIT 1`).get(`%${rawId}%`) as
              | { id: number; title: string }
              | undefined);
      if (!row) throw new Error(`Experimento inicial não encontrado: ${rawId}`);
      return { key: `experiment:${row.id}`, type: "experiment", id: row.id, label: row.title, hop: 0 };
    }
    case "subject": {
      const row =
        typeof rawId === "number"
          ? (db.prepare(`SELECT id, term FROM subject_terms WHERE id = ?`).get(rawId) as { id: number; term: string } | undefined)
          : (db.prepare(`SELECT id, term FROM subject_terms WHERE LOWER(term) LIKE LOWER(?) LIMIT 1`).get(`%${rawId}%`) as
              | { id: number; term: string }
              | undefined);
      if (!row) throw new Error(`Assunto inicial não encontrado: ${rawId}`);
      return { key: `subject:${row.id}`, type: "subject", id: row.id, label: row.term, hop: 0 };
    }
    case "person": {
      const row =
        typeof rawId === "number"
          ? (db.prepare(`SELECT id, name FROM persons WHERE id = ?`).get(rawId) as { id: number; name: string } | undefined)
          : (db.prepare(`SELECT id, name FROM persons WHERE LOWER(name) LIKE LOWER(?) LIMIT 1`).get(`%${rawId}%`) as
              | { id: number; name: string }
              | undefined);
      if (!row) throw new Error(`Pessoa inicial não encontrada: ${rawId}`);
      return { key: `person:${row.id}`, type: "person", id: row.id, label: row.name, hop: 0 };
    }
    case "place": {
      const row =
        typeof rawId === "number"
          ? (db.prepare(`SELECT id, name FROM places WHERE id = ?`).get(rawId) as { id: number; name: string } | undefined)
          : (db.prepare(`SELECT id, name FROM places WHERE LOWER(name) LIKE LOWER(?) LIMIT 1`).get(`%${rawId}%`) as
              | { id: number; name: string }
              | undefined);
      if (!row) throw new Error(`Lugar inicial não encontrado: ${rawId}`);
      return { key: `place:${row.id}`, type: "place", id: row.id, label: row.name, hop: 0 };
    }
    case "bib": {
      const row =
        typeof rawId === "number"
          ? (db.prepare(`SELECT id, COALESCE(title, raw_entry) AS label FROM bibliography_works WHERE id = ?`).get(rawId) as
              | { id: number; label: string }
              | undefined)
          : (db
              .prepare(`SELECT id, COALESCE(title, raw_entry) AS label FROM bibliography_works WHERE LOWER(raw_entry) LIKE LOWER(?) LIMIT 1`)
              .get(`%${rawId}%`) as { id: number; label: string } | undefined);
      if (!row) throw new Error(`Obra bibliográfica inicial não encontrada: ${rawId}`);
      return { key: `bib:${row.id}`, type: "bib", id: row.id, label: row.label, hop: 0 };
    }
    case "foreign_term": {
      const row =
        typeof rawId === "number"
          ? (db.prepare(`SELECT id, term FROM foreign_terms WHERE id = ?`).get(rawId) as { id: number; term: string } | undefined)
          : (db.prepare(`SELECT id, term FROM foreign_terms WHERE LOWER(term) LIKE LOWER(?) LIMIT 1`).get(`%${rawId}%`) as
              | { id: number; term: string }
              | undefined);
      if (!row) throw new Error(`Estrangeirismo inicial não encontrado: ${rawId}`);
      return { key: `foreign_term:${row.id}`, type: "foreign_term", id: row.id, label: row.term, hop: 0 };
    }
    case "chronology": {
      const row =
        typeof rawId === "number"
          ? (db.prepare(`SELECT id, historical_date AS label FROM chronology_events WHERE id = ?`).get(rawId) as
              | { id: number; label: string }
              | undefined)
          : (db
              .prepare(`SELECT id, historical_date AS label FROM chronology_events WHERE LOWER(historical_date) LIKE LOWER(?) OR LOWER(description) LIKE LOWER(?) LIMIT 1`)
              .get(`%${rawId}%`, `%${rawId}%`) as { id: number; label: string } | undefined);
      if (!row) throw new Error(`Evento cronológico inicial não encontrado: ${rawId}`);
      return { key: `chronology:${row.id}`, type: "chronology", id: row.id, label: row.label, hop: 0 };
    }
  }
}

export function traverseGraph(
  startInput: z.infer<typeof TraverseGraphInputSchema.start_node>,
  relationTypes?: RelationType[],
  maxHops = 2
) {
  const db = getDb();
  const allowed = new Set<RelationType>(
    relationTypes && relationTypes.length > 0
      ? relationTypes
      : ["cross_ref", "bib_ref", "subject", "person", "place", "foreign_term", "chronology", "subsection"]
  );

  const subjFk = resolveJoinColumn("experiment_subjects", ["subject_id", "subject_term_id"]);
  const personFk = resolveJoinColumn("experiment_persons", ["person_id"]);
  const placeFk = resolveJoinColumn("experiment_places", ["place_id"]);
  const chronFk = resolveJoinColumn("experiment_chronology", ["chronology_id", "chronology_event_id", "event_id"]);
  const ftFk = resolveJoinColumn("experiment_foreign_terms", ["foreign_term_id", "term_id"]);

  const startNode = resolveStartNode(startInput);
  const nodes = new Map<string, GraphNode>([[startNode.key, startNode]]);
  const edges: GraphEdge[] = [];
  const edgeKeys = new Set<string>();
  const queue: GraphNode[] = [startNode];

  const MAX_NODES = 120;
  const NEIGHBOR_CAP = 12;

  const pushNeighbor = (from: GraphNode, toType: NodeType, toId: number, toLabel: string, relation: RelationType, meta?: string) => {
    const key = `${toType}:${toId}`;
    const ek = `${from.key}->${key}:${relation}`;
    if (!edgeKeys.has(ek)) {
      edgeKeys.add(ek);
      edges.push({ from: from.key, to: key, relation, meta });
    }
    if (!nodes.has(key) && nodes.size < MAX_NODES) {
      const nextNode: GraphNode = { key, type: toType, id: toId, label: toLabel, hop: from.hop + 1 };
      nodes.set(key, nextNode);
      if (nextNode.hop < maxHops) {
        queue.push(nextNode);
      }
    }
  };

  while (queue.length > 0 && nodes.size < MAX_NODES) {
    const current = queue.shift()!;
    if (current.hop >= maxHops) continue;

    if (current.type === "experiment") {
      if (allowed.has("cross_ref")) {
        const outRefs = db
          .prepare(
            `SELECT ecr.target_experiment_id AS id, e.title, ecr.raw_citation
             FROM experiment_cross_refs ecr
             JOIN experiments e ON e.id = ecr.target_experiment_id
             WHERE ecr.source_experiment_id = ? LIMIT ?`
          )
          .all(current.id, NEIGHBOR_CAP) as Array<{ id: number; title: string; raw_citation: string }>;
        for (const r of outRefs) pushNeighbor(current, "experiment", r.id, r.title, "cross_ref", r.raw_citation);

        const inRefs = db
          .prepare(
            `SELECT ecr.source_experiment_id AS id, e.title, ecr.raw_citation
             FROM experiment_cross_refs ecr
             JOIN experiments e ON e.id = ecr.source_experiment_id
             WHERE ecr.target_experiment_id = ? LIMIT ?`
          )
          .all(current.id, NEIGHBOR_CAP) as Array<{ id: number; title: string; raw_citation: string }>;
        for (const r of inRefs) pushNeighbor(current, "experiment", r.id, r.title, "cross_ref", `incoming:${r.raw_citation}`);
      }

      if (allowed.has("subsection")) {
        const siblings = db
          .prepare(
            `SELECT e2.id, e2.title
             FROM experiments e1
             JOIN experiments e2 ON e2.subsection_id = e1.subsection_id
             WHERE e1.id = ? AND e2.id != ?
             LIMIT ?`
          )
          .all(current.id, current.id, 6) as Array<{ id: number; title: string }>;
        for (const s of siblings) pushNeighbor(current, "experiment", s.id, s.title, "subsection", "mesma_subsecao");
      }

      if (allowed.has("subject")) {
        const rows = db
          .prepare(
            `SELECT st.id, st.term, es.is_primary_ref FROM experiment_subjects es JOIN subject_terms st ON st.id = es."${subjFk}" WHERE es.experiment_id = ? ORDER BY es.is_primary_ref DESC LIMIT ?`
          )
          .all(current.id, NEIGHBOR_CAP) as Array<{ id: number; term: string; is_primary_ref: number }>;
        for (const r of rows) pushNeighbor(current, "subject", r.id, r.term, "subject", r.is_primary_ref ? "primary" : undefined);
      }

      if (allowed.has("person")) {
        const rows = db
          .prepare(
            `SELECT p.id, p.name, ep.is_primary_ref FROM experiment_persons ep JOIN persons p ON p.id = ep."${personFk}" WHERE ep.experiment_id = ? ORDER BY ep.is_primary_ref DESC LIMIT ?`
          )
          .all(current.id, NEIGHBOR_CAP) as Array<{ id: number; name: string; is_primary_ref: number }>;
        for (const r of rows) pushNeighbor(current, "person", r.id, r.name, "person", r.is_primary_ref ? "primary" : undefined);
      }

      if (allowed.has("place")) {
        const rows = db
          .prepare(
            `SELECT pl.id, pl.name, epl.is_primary_ref FROM experiment_places epl JOIN places pl ON pl.id = epl."${placeFk}" WHERE epl.experiment_id = ? ORDER BY epl.is_primary_ref DESC LIMIT ?`
          )
          .all(current.id, NEIGHBOR_CAP) as Array<{ id: number; name: string; is_primary_ref: number }>;
        for (const r of rows) pushNeighbor(current, "place", r.id, r.name, "place", r.is_primary_ref ? "primary" : undefined);
      }

      if (allowed.has("bib_ref")) {
        const rows = db
          .prepare(
            `SELECT bw.id, COALESCE(bw.title, bw.raw_entry) AS label FROM experiment_bib_refs ebr JOIN bibliography_works bw ON bw.id = ebr.bib_work_id WHERE ebr.experiment_id = ? LIMIT ?`
          )
          .all(current.id, NEIGHBOR_CAP) as Array<{ id: number; label: string }>;
        for (const r of rows) pushNeighbor(current, "bib", r.id, r.label, "bib_ref");
      }

      if (allowed.has("foreign_term")) {
        const rows = db
          .prepare(
            `SELECT ft.id, ft.term FROM experiment_foreign_terms eft JOIN foreign_terms ft ON ft.id = eft."${ftFk}" WHERE eft.experiment_id = ? LIMIT ?`
          )
          .all(current.id, NEIGHBOR_CAP) as Array<{ id: number; term: string }>;
        for (const r of rows) pushNeighbor(current, "foreign_term", r.id, r.term, "foreign_term");
      }

      if (allowed.has("chronology")) {
        const rows = db
          .prepare(
            `SELECT ce.id, ce.historical_date AS label FROM experiment_chronology ec JOIN chronology_events ce ON ce.id = ec."${chronFk}" WHERE ec.experiment_id = ? LIMIT ?`
          )
          .all(current.id, NEIGHBOR_CAP) as Array<{ id: number; label: string }>;
        for (const r of rows) pushNeighbor(current, "chronology", r.id, r.label, "chronology");
      }
    } else if (current.type === "subject" && allowed.has("subject")) {
      const exps = db
        .prepare(
          `SELECT e.id, e.title, es.is_primary_ref FROM experiment_subjects es JOIN experiments e ON e.id = es.experiment_id WHERE es."${subjFk}" = ? ORDER BY es.is_primary_ref DESC LIMIT ?`
        )
        .all(current.id, NEIGHBOR_CAP) as Array<{ id: number; title: string; is_primary_ref: number }>;
      for (const e of exps) pushNeighbor(current, "experiment", e.id, e.title, "subject", e.is_primary_ref ? "primary" : undefined);
    } else if (current.type === "person" && allowed.has("person")) {
      const exps = db
        .prepare(
          `SELECT e.id, e.title FROM experiment_persons ep JOIN experiments e ON e.id = ep.experiment_id WHERE ep."${personFk}" = ? LIMIT ?`
        )
        .all(current.id, NEIGHBOR_CAP) as Array<{ id: number; title: string }>;
      for (const e of exps) pushNeighbor(current, "experiment", e.id, e.title, "person");
    } else if (current.type === "place" && allowed.has("place")) {
      const exps = db
        .prepare(
          `SELECT e.id, e.title FROM experiment_places epl JOIN experiments e ON e.id = epl.experiment_id WHERE epl."${placeFk}" = ? LIMIT ?`
        )
        .all(current.id, NEIGHBOR_CAP) as Array<{ id: number; title: string }>;
      for (const e of exps) pushNeighbor(current, "experiment", e.id, e.title, "place");
    } else if (current.type === "bib" && allowed.has("bib_ref")) {
      const exps = db
        .prepare(
          `SELECT e.id, e.title FROM experiment_bib_refs ebr JOIN experiments e ON e.id = ebr.experiment_id WHERE ebr.bib_work_id = ? LIMIT ?`
        )
        .all(current.id, NEIGHBOR_CAP) as Array<{ id: number; title: string }>;
      for (const e of exps) pushNeighbor(current, "experiment", e.id, e.title, "bib_ref");
    } else if (current.type === "foreign_term" && allowed.has("foreign_term")) {
      const exps = db
        .prepare(
          `SELECT e.id, e.title FROM experiment_foreign_terms eft JOIN experiments e ON e.id = eft.experiment_id WHERE eft."${ftFk}" = ? LIMIT ?`
        )
        .all(current.id, NEIGHBOR_CAP) as Array<{ id: number; title: string }>;
      for (const e of exps) pushNeighbor(current, "experiment", e.id, e.title, "foreign_term");
    } else if (current.type === "chronology" && allowed.has("chronology")) {
      const exps = db
        .prepare(
          `SELECT e.id, e.title FROM experiment_chronology ec JOIN experiments e ON e.id = ec.experiment_id WHERE ec."${chronFk}" = ? LIMIT ?`
        )
        .all(current.id, NEIGHBOR_CAP) as Array<{ id: number; title: string }>;
      for (const e of exps) pushNeighbor(current, "experiment", e.id, e.title, "chronology");
    }
  }

  return {
    start_node: startNode,
    max_hops: maxHops,
    relation_types: Array.from(allowed),
    node_count: nodes.size,
    edge_count: edges.length,
    nodes: Array.from(nodes.values()),
    edges,
  };
}
