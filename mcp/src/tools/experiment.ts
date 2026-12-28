import { z } from "zod";
import { getDb, resolveJoinColumn } from "../db.js";

export const GetExperimentInputSchema = {
  exp_id: z.number().int().min(1).max(700).describe("ID do experimento (1 a 700). Invariante 1:1: printed_page = exp_id + 64."),
  include_indices: z.boolean().default(true).describe("Incluir todos os índices vinculados (assuntos, pessoas, lugares, cronologia, estrangeirismos, V. Página, V. Bib.)."),
};

interface ExperimentRow {
  id: number;
  subsection_id: number;
  printed_page: number;
  pdf_page: number;
  title: string;
  raw_text: string | null;
  subsection_title: string;
  section_id: number;
  section_roman: string;
  section_title: string;
}

interface BlockRow {
  id: number;
  block_order: number;
  block_type: string;
  lead_in: string | null;
  content: string;
}

interface ListItemRow {
  id: number;
  block_id: number;
  item_number: number;
  content: string;
}

export function getExperiment(expId: number, includeIndices = true) {
  const db = getDb();

  const exp = db
    .prepare(
      `
      SELECT
        e.id,
        e.subsection_id,
        e.printed_page,
        e.pdf_page,
        e.title,
        e.raw_text,
        sub.title AS subsection_title,
        s.id AS section_id,
        s.roman_numeral AS section_roman,
        s.title AS section_title
      FROM experiments e
      JOIN subsections sub ON sub.id = e.subsection_id
      JOIN sections s ON s.id = sub.section_id
      WHERE e.id = ?
    `
    )
    .get(expId) as ExperimentRow | undefined;

  if (!exp) {
    throw new Error(`Experimento #${expId} não encontrado no banco.`);
  }

  const blocks = db
    .prepare(
      `SELECT id, block_order, block_type, lead_in, content FROM experiment_blocks WHERE experiment_id = ? ORDER BY block_order ASC, id ASC`
    )
    .all(expId) as unknown as BlockRow[];

  const listItemsStmt = db.prepare(
    `SELECT id, block_id, item_number, content FROM experiment_list_items WHERE block_id = ? ORDER BY item_number ASC, id ASC`
  );

  const enrichedBlocks = blocks.map((b) => ({
    id: b.id,
    block_order: b.block_order,
    block_type: b.block_type,
    lead_in: b.lead_in,
    content: b.content,
    list_items: listItemsStmt.all(b.id) as unknown as ListItemRow[],
  }));

  const result: Record<string, unknown> = {
    id: exp.id,
    invariant_check: exp.printed_page === exp.id + 64,
    printed_page: exp.printed_page,
    pdf_page: exp.pdf_page,
    title: exp.title,
    section: {
      id: exp.section_id,
      roman_numeral: exp.section_roman,
      title: exp.section_title,
    },
    subsection: {
      id: exp.subsection_id,
      title: exp.subsection_title,
    },
    blocks: enrichedBlocks,
    raw_text: exp.raw_text,
  };

  if (includeIndices) {
    const subjFk = resolveJoinColumn("experiment_subjects", ["subject_id", "subject_term_id"]);
    const personFk = resolveJoinColumn("experiment_persons", ["person_id"]);
    const placeFk = resolveJoinColumn("experiment_places", ["place_id"]);
    const chronFk = resolveJoinColumn("experiment_chronology", ["chronology_id", "chronology_event_id", "event_id"]);
    const ftFk = resolveJoinColumn("experiment_foreign_terms", ["foreign_term_id", "term_id"]);

    const subjects = db
      .prepare(
        `SELECT st.id, st.term, st.parent_id, es.is_primary_ref FROM experiment_subjects es JOIN subject_terms st ON st.id = es."${subjFk}" WHERE es.experiment_id = ? ORDER BY es.is_primary_ref DESC, st.term ASC`
      )
      .all(expId);

    const persons = db
      .prepare(
        `SELECT p.id, p.name, p.life_dates, ep.is_primary_ref FROM experiment_persons ep JOIN persons p ON p.id = ep."${personFk}" WHERE ep.experiment_id = ? ORDER BY ep.is_primary_ref DESC, p.name ASC`
      )
      .all(expId);

    const places = db
      .prepare(
        `SELECT pl.id, pl.name, epl.is_primary_ref FROM experiment_places epl JOIN places pl ON pl.id = epl."${placeFk}" WHERE epl.experiment_id = ? ORDER BY epl.is_primary_ref DESC, pl.name ASC`
      )
      .all(expId);

    const chronology = db
      .prepare(
        `SELECT ce.id, ce.historical_date, ce.description, ec.is_primary_ref FROM experiment_chronology ec JOIN chronology_events ce ON ce.id = ec."${chronFk}" WHERE ec.experiment_id = ? ORDER BY ec.is_primary_ref DESC, ce.historical_date ASC`
      )
      .all(expId);

    const foreignTerms = db
      .prepare(
        `SELECT ft.id, ft.term, ft.language, ft.translation, ft.thematic_section, eft.is_primary_ref FROM experiment_foreign_terms eft JOIN foreign_terms ft ON ft.id = eft."${ftFk}" WHERE eft.experiment_id = ? ORDER BY eft.is_primary_ref DESC, ft.term ASC`
      )
      .all(expId);

    const outgoingCrossRefs = db
      .prepare(
        `SELECT ecr.id, ecr.target_experiment_id, e2.title AS target_title, ecr.source_block_id, ecr.raw_citation FROM experiment_cross_refs ecr LEFT JOIN experiments e2 ON e2.id = ecr.target_experiment_id WHERE ecr.source_experiment_id = ?`
      )
      .all(expId);

    const incomingCrossRefs = db
      .prepare(
        `SELECT ecr.id, ecr.source_experiment_id, e2.title AS source_title, ecr.raw_citation FROM experiment_cross_refs ecr LEFT JOIN experiments e2 ON e2.id = ecr.source_experiment_id WHERE ecr.target_experiment_id = ?`
      )
      .all(expId);

    const bibRefs = db
      .prepare(
        `SELECT bw.id, bw.author, bw.title, bw.year, bw.raw_entry, ebr.source_block_id FROM experiment_bib_refs ebr JOIN bibliography_works bw ON bw.id = ebr.bib_work_id WHERE ebr.experiment_id = ?`
      )
      .all(expId);

    result.indices = {
      subjects,
      persons,
      places,
      chronology,
      foreign_terms: foreignTerms,
      cross_refs: {
        outgoing: outgoingCrossRefs,
        incoming: incomingCrossRefs,
      },
      bib_refs: bibRefs,
    };
  }

  return result;
}
