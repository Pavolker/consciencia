import { z } from "zod";
import { getDb, resolveJoinColumn } from "../db.js";
export const IndexTypeSchema = z.enum([
    "sections",
    "subsections",
    "general",
    "glossary",
    "acronyms",
    "bibliography",
    "foreign_terms",
    "chronology",
    "persons",
    "places",
    "subjects",
]);
export const QueryIndexInputSchema = {
    index_type: IndexTypeSchema.describe("Qual dos 11 índices consultar: sections, subsections, general, glossary, acronyms, bibliography, foreign_terms, chronology, persons, places, subjects."),
    term: z.string().min(1).describe("Termo, nome, sigla, data ou trecho para buscar no índice."),
};
export function queryIndex(indexType, term, limit = 30) {
    const db = getDb();
    const pattern = `%${term.trim()}%`;
    switch (indexType) {
        case "sections": {
            const rows = db
                .prepare(`SELECT s.id, s.roman_numeral, s.title, COUNT(DISTINCT sub.id) AS subsection_count
           FROM sections s
           LEFT JOIN subsections sub ON sub.section_id = s.id
           WHERE LOWER(s.title) LIKE LOWER(?) OR LOWER(s.roman_numeral) LIKE LOWER(?)
           GROUP BY s.id
           ORDER BY s.id ASC
           LIMIT ?`)
                .all(pattern, pattern, limit);
            return { index_type: indexType, term, count: rows.length, entries: rows };
        }
        case "subsections": {
            const rows = db
                .prepare(`SELECT sub.id, sub.section_id, s.roman_numeral, s.title AS section_title, sub.title, COUNT(e.id) AS experiment_count
           FROM subsections sub
           JOIN sections s ON s.id = sub.section_id
           LEFT JOIN experiments e ON e.subsection_id = sub.id
           WHERE LOWER(sub.title) LIKE LOWER(?) OR LOWER(s.title) LIKE LOWER(?)
           GROUP BY sub.id
           ORDER BY sub.id ASC
           LIMIT ?`)
                .all(pattern, pattern, limit);
            return { index_type: indexType, term, count: rows.length, entries: rows };
        }
        case "general": {
            const rows = db
                .prepare(`SELECT e.id AS experiment_id, e.printed_page, e.title, sub.title AS subsection_title, s.roman_numeral, s.title AS section_title
           FROM experiments e
           JOIN subsections sub ON sub.id = e.subsection_id
           JOIN sections s ON s.id = sub.section_id
           WHERE LOWER(e.title) LIKE LOWER(?) OR CAST(e.id AS TEXT) = ?
           ORDER BY e.id ASC
           LIMIT ?`)
                .all(pattern, term.trim(), limit);
            return { index_type: indexType, term, count: rows.length, entries: rows };
        }
        case "glossary": {
            const rows = db
                .prepare(`SELECT id, term, etymology, definition
           FROM glossary_terms
           WHERE LOWER(term) LIKE LOWER(?) OR LOWER(definition) LIKE LOWER(?)
           ORDER BY term ASC
           LIMIT ?`)
                .all(pattern, pattern, limit);
            return { index_type: indexType, term, count: rows.length, entries: rows };
        }
        case "acronyms": {
            const rows = db
                .prepare(`SELECT id, acronym, meaning
           FROM acronyms
           WHERE LOWER(acronym) LIKE LOWER(?) OR LOWER(meaning) LIKE LOWER(?)
           ORDER BY acronym ASC
           LIMIT ?`)
                .all(pattern, pattern, limit);
            return { index_type: indexType, term, count: rows.length, entries: rows };
        }
        case "bibliography": {
            const rows = db
                .prepare(`SELECT bw.id, bw.author, bw.title, bw.year, bw.raw_entry,
                  GROUP_CONCAT(DISTINCT ebr.experiment_id) AS experiment_ids
           FROM bibliography_works bw
           LEFT JOIN experiment_bib_refs ebr ON ebr.bib_work_id = bw.id
           WHERE LOWER(bw.raw_entry) LIKE LOWER(?) OR LOWER(COALESCE(bw.author, '')) LIKE LOWER(?) OR LOWER(COALESCE(bw.title, '')) LIKE LOWER(?)
           GROUP BY bw.id
           ORDER BY bw.id ASC
           LIMIT ?`)
                .all(pattern, pattern, pattern, limit);
            const formatted = rows.map((r) => ({
                ...r,
                experiment_ids: typeof r.experiment_ids === "string"
                    ? r.experiment_ids.split(",").map((x) => Number(x)).filter(Boolean)
                    : [],
            }));
            return { index_type: indexType, term, count: formatted.length, entries: formatted };
        }
        case "foreign_terms": {
            const fk = resolveJoinColumn("experiment_foreign_terms", ["foreign_term_id", "term_id"]);
            const rows = db
                .prepare(`SELECT ft.id, ft.term, ft.language, ft.translation, ft.thematic_section,
                  GROUP_CONCAT(DISTINCT eft.experiment_id) AS experiment_ids
           FROM foreign_terms ft
           LEFT JOIN experiment_foreign_terms eft ON eft."${fk}" = ft.id
           WHERE LOWER(ft.term) LIKE LOWER(?) OR LOWER(COALESCE(ft.translation, '')) LIKE LOWER(?) OR LOWER(COALESCE(ft.language, '')) LIKE LOWER(?)
           GROUP BY ft.id
           ORDER BY ft.term ASC
           LIMIT ?`)
                .all(pattern, pattern, pattern, limit);
            const formatted = rows.map((r) => ({
                ...r,
                experiment_ids: typeof r.experiment_ids === "string"
                    ? r.experiment_ids.split(",").map((x) => Number(x)).filter(Boolean)
                    : [],
            }));
            return { index_type: indexType, term, count: formatted.length, entries: formatted };
        }
        case "chronology": {
            const fk = resolveJoinColumn("experiment_chronology", ["chronology_id", "chronology_event_id", "event_id"]);
            const rows = db
                .prepare(`SELECT ce.id, ce.historical_date, ce.description,
                  GROUP_CONCAT(DISTINCT ec.experiment_id) AS experiment_ids
           FROM chronology_events ce
           LEFT JOIN experiment_chronology ec ON ec."${fk}" = ce.id
           WHERE LOWER(ce.historical_date) LIKE LOWER(?) OR LOWER(ce.description) LIKE LOWER(?)
           GROUP BY ce.id
           ORDER BY ce.historical_date ASC
           LIMIT ?`)
                .all(pattern, pattern, limit);
            const formatted = rows.map((r) => ({
                ...r,
                experiment_ids: typeof r.experiment_ids === "string"
                    ? r.experiment_ids.split(",").map((x) => Number(x)).filter(Boolean)
                    : [],
            }));
            return { index_type: indexType, term, count: formatted.length, entries: formatted };
        }
        case "persons": {
            const fk = resolveJoinColumn("experiment_persons", ["person_id"]);
            const rows = db
                .prepare(`SELECT p.id, p.name, p.life_dates,
                  GROUP_CONCAT(DISTINCT ep.experiment_id) AS experiment_ids
           FROM persons p
           LEFT JOIN experiment_persons ep ON ep."${fk}" = p.id
           WHERE LOWER(p.name) LIKE LOWER(?)
           GROUP BY p.id
           ORDER BY p.name ASC
           LIMIT ?`)
                .all(pattern, limit);
            const formatted = rows.map((r) => ({
                ...r,
                experiment_ids: typeof r.experiment_ids === "string"
                    ? r.experiment_ids.split(",").map((x) => Number(x)).filter(Boolean)
                    : [],
            }));
            return { index_type: indexType, term, count: formatted.length, entries: formatted };
        }
        case "places": {
            const fk = resolveJoinColumn("experiment_places", ["place_id"]);
            const rows = db
                .prepare(`SELECT pl.id, pl.name,
                  GROUP_CONCAT(DISTINCT epl.experiment_id) AS experiment_ids
           FROM places pl
           LEFT JOIN experiment_places epl ON epl."${fk}" = pl.id
           WHERE LOWER(pl.name) LIKE LOWER(?)
           GROUP BY pl.id
           ORDER BY pl.name ASC
           LIMIT ?`)
                .all(pattern, limit);
            const formatted = rows.map((r) => ({
                ...r,
                experiment_ids: typeof r.experiment_ids === "string"
                    ? r.experiment_ids.split(",").map((x) => Number(x)).filter(Boolean)
                    : [],
            }));
            return { index_type: indexType, term, count: formatted.length, entries: formatted };
        }
        case "subjects": {
            const fk = resolveJoinColumn("experiment_subjects", ["subject_id", "subject_term_id"]);
            const rows = db
                .prepare(`SELECT st.id, st.parent_id, parent.term AS parent_term, st.term, st.see_also_term_id,
                  sa.term AS see_also_term,
                  GROUP_CONCAT(DISTINCT es.experiment_id) AS experiment_ids
           FROM subject_terms st
           LEFT JOIN subject_terms parent ON parent.id = st.parent_id
           LEFT JOIN subject_terms sa ON sa.id = st.see_also_term_id
           LEFT JOIN experiment_subjects es ON es."${fk}" = st.id
           WHERE LOWER(st.term) LIKE LOWER(?)
           GROUP BY st.id
           ORDER BY st.term ASC
           LIMIT ?`)
                .all(pattern, limit);
            const formatted = rows.map((r) => ({
                ...r,
                experiment_ids: typeof r.experiment_ids === "string"
                    ? r.experiment_ids.split(",").map((x) => Number(x)).filter(Boolean)
                    : [],
            }));
            return { index_type: indexType, term, count: formatted.length, entries: formatted };
        }
    }
}
