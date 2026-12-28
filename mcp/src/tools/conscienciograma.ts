import { z } from "zod";
import { getDb } from "../db.js";

export const UserStateSchema = z
  .object({
    answered_experiments: z
      .record(z.string(), z.number().min(0).max(10))
      .optional()
      .describe("Mapa exp_id -> nota obtida (0..1 ou 1..5 ou 0..10; normalizado automaticamente para 0..1)."),
    current_scores: z
      .record(z.string(), z.number().min(0).max(10))
      .optional()
      .describe("Mapa section_id -> nota estimada da seção."),
    known_sections: z.array(z.number().int().min(1).max(40)).optional(),
    focus_areas: z.array(z.string().min(1)).optional().describe("Temas ou palavras-chave prioritárias para o usuário."),
    max_recommendations: z.number().int().min(1).max(30).default(10).optional(),
  })
  .default({});

export const ConscienciogramaModeSchema = z
  .enum(["diagnostic", "voi_next", "mcda_profile", "full"])
  .default("full");

export const EvaluateConscienciogramaInputSchema = {
  user_state: UserStateSchema.describe("Estado atual da autoavaliação conscienciométrica do usuário."),
  mode: ConscienciogramaModeSchema.describe(
    "Modo de execução: diagnostic, voi_next, mcda_profile ou full."
  ),
};

type UserState = z.infer<typeof UserStateSchema>;
type Mode = z.infer<typeof ConscienciogramaModeSchema>;

function normalizeScore(val: number): number {
  if (val <= 1) return Math.max(0, val);
  if (val <= 5) return val / 5;
  return Math.min(1, val / 10);
}

interface SectionAggRow {
  section_id: number;
  roman_numeral: string;
  section_title: string;
  subsection_count: number;
  experiment_count: number;
  test_block_count: number;
}

interface ExperimentCandidateRow {
  experiment_id: number;
  title: string;
  printed_page: number;
  section_id: number;
  section_roman: string;
  section_title: string;
  subsection_id: number;
  subsection_title: string;
  has_test_block: number;
  test_prompt: string | null;
  cross_ref_degree: number;
}

export function evaluateConscienciograma(userState: UserState = {}, mode: Mode = "full") {
  const db = getDb();

  const answeredMap = new Map<number, number>();
  if (userState.answered_experiments) {
    for (const [k, v] of Object.entries(userState.answered_experiments)) {
      const id = Number(k);
      if (Number.isInteger(id) && id >= 1 && id <= 700) {
        answeredMap.set(id, normalizeScore(v));
      }
    }
  }

  const sectionScoreOverride = new Map<number, number>();
  if (userState.current_scores) {
    for (const [k, v] of Object.entries(userState.current_scores)) {
      const id = Number(k);
      if (Number.isInteger(id) && id >= 1) {
        sectionScoreOverride.set(id, normalizeScore(v));
      }
    }
  }

  const focusTokens = (userState.focus_areas || []).map((f) => f.toLowerCase().trim()).filter(Boolean);
  const maxRecs = userState.max_recommendations ?? 10;

  const sectionRows = db
    .prepare(
      `
      SELECT
        s.id AS section_id,
        s.roman_numeral,
        s.title AS section_title,
        COUNT(DISTINCT sub.id) AS subsection_count,
        COUNT(DISTINCT e.id) AS experiment_count,
        COUNT(DISTINCT CASE
          WHEN LOWER(COALESCE(eb.lead_in, '')) LIKE 'teste%' OR eb.block_type = 'test'
          THEN eb.id
        END) AS test_block_count
      FROM sections s
      LEFT JOIN subsections sub ON sub.section_id = s.id
      LEFT JOIN experiments e ON e.subsection_id = sub.id
      LEFT JOIN experiment_blocks eb ON eb.experiment_id = e.id
      GROUP BY s.id
      ORDER BY s.id ASC
    `
    )
    .all() as unknown as SectionAggRow[];

  const expSectionRows = db
    .prepare(
      `SELECT e.id AS experiment_id, sub.section_id
       FROM experiments e
       JOIN subsections sub ON sub.id = e.subsection_id`
    )
    .all() as Array<{ experiment_id: number; section_id: number }>;

  const answeredBySection = new Map<number, number[]>();
  for (const row of expSectionRows) {
    const score = answeredMap.get(row.experiment_id);
    if (score !== undefined) {
      const list = answeredBySection.get(row.section_id) || [];
      list.push(score);
      answeredBySection.set(row.section_id, list);
    }
  }

  // MCDA across the 40 sections
  const totalExperiments = sectionRows.reduce((acc, s) => acc + s.experiment_count, 0) || 700;
  const totalTests = sectionRows.reduce((acc, s) => acc + s.test_block_count, 0) || 227;

  const sectionProfiles = sectionRows.map((s) => {
    const scores = answeredBySection.get(s.section_id) || [];
    const coverage = s.experiment_count > 0 ? scores.length / s.experiment_count : 0;
    const isFocus =
      focusTokens.length > 0 &&
      focusTokens.some((ft) => s.section_title.toLowerCase().includes(ft));

    const estimatedScore =
      scores.length > 0
        ? scores.reduce((a, b) => a + b, 0) / scores.length
        : sectionScoreOverride.get(s.section_id) ??
          (userState.known_sections?.includes(s.section_id) ? 0.65 : 0.5);

    // MCDA criteria weights: density (0.35), test richness (0.35), focus alignment (0.30)
    const densityNorm = (s.experiment_count / totalExperiments) * 40;
    const testNorm = (s.test_block_count / Math.max(1, totalTests)) * 40;
    const focusWeight = isFocus ? 1.5 : 1.0;
    const mcdaWeight = Number(((0.35 * densityNorm + 0.35 * testNorm + 0.3) * focusWeight).toFixed(4));
    const uncertainty = Number((1 - coverage).toFixed(4));

    return {
      section_id: s.section_id,
      roman_numeral: s.roman_numeral,
      title: s.section_title,
      subsection_count: s.subsection_count,
      experiment_count: s.experiment_count,
      test_block_count: s.test_block_count,
      answered_count: scores.length,
      coverage: Number(coverage.toFixed(4)),
      estimated_score: Number(estimatedScore.toFixed(4)),
      mcda_weight: mcdaWeight,
      epistemic_uncertainty: uncertainty,
      focus_match: isFocus,
    };
  });

  const weightSum = sectionProfiles.reduce((acc, s) => acc + s.mcda_weight, 0) || 1;
  const mcdaGlobalIndex = Number(
    (
      (sectionProfiles.reduce((acc, s) => acc + s.estimated_score * s.mcda_weight, 0) / weightSum) *
      100
    ).toFixed(2)
  );
  const globalCoverage = Number((answeredMap.size / Math.max(1, totalExperiments)).toFixed(4));

  const mcdaSummary = {
    sections_total: sectionProfiles.length,
    subsections_total: sectionRows.reduce((acc, s) => acc + s.subsection_count, 0),
    experiments_total: totalExperiments,
    test_blocks_total: totalTests,
    answered_experiments_count: answeredMap.size,
    global_coverage: globalCoverage,
    mcda_conscienciometric_index: mcdaGlobalIndex,
  };

  if (mode === "mcda_profile") {
    return {
      mode,
      mcda_summary: mcdaSummary,
      section_profiles: sectionProfiles,
    };
  }

  // VoI (Value of Information) ranking for unanswered experiments
  const sectionProfileMap = new Map(sectionProfiles.map((sp) => [sp.section_id, sp]));

  const expCandidates = db
    .prepare(
      `
      SELECT
        e.id AS experiment_id,
        e.title,
        e.printed_page,
        s.id AS section_id,
        s.roman_numeral AS section_roman,
        s.title AS section_title,
        sub.id AS subsection_id,
        sub.title AS subsection_title,
        MAX(CASE
          WHEN LOWER(COALESCE(eb.lead_in, '')) LIKE 'teste%' OR eb.block_type = 'test'
          THEN 1 ELSE 0
        END) AS has_test_block,
        MAX(CASE
          WHEN LOWER(COALESCE(eb.lead_in, '')) LIKE 'teste%' OR eb.block_type = 'test'
          THEN eb.content ELSE NULL
        END) AS test_prompt,
        (
          SELECT COUNT(*) FROM experiment_cross_refs ecr
          WHERE ecr.source_experiment_id = e.id OR ecr.target_experiment_id = e.id
        ) AS cross_ref_degree
      FROM experiments e
      JOIN subsections sub ON sub.id = e.subsection_id
      JOIN sections s ON s.id = sub.section_id
      LEFT JOIN experiment_blocks eb ON eb.experiment_id = e.id
      GROUP BY e.id
    `
    )
    .all() as unknown as ExperimentCandidateRow[];

  const voiCandidates = expCandidates
    .filter((c) => !answeredMap.has(c.experiment_id))
    .map((c) => {
      const sp = sectionProfileMap.get(c.section_id);
      const sectionWeight = sp?.mcda_weight ?? 1.0;
      const uncertainty = sp?.epistemic_uncertainty ?? 1.0;
      const testMultiplier = c.has_test_block ? 1.6 : 1.0;
      const centrality = 1 + Math.log1p(c.cross_ref_degree) * 0.25;
      const focusHit =
        focusTokens.length > 0 &&
        focusTokens.some(
          (ft) =>
            c.title.toLowerCase().includes(ft) ||
            c.subsection_title.toLowerCase().includes(ft) ||
            c.section_title.toLowerCase().includes(ft)
        );
      const focusMultiplier = focusHit ? 1.5 : 1.0;

      const voiScore = Number(
        (sectionWeight * (0.4 + 0.6 * uncertainty) * testMultiplier * centrality * focusMultiplier).toFixed(4)
      );

      const promptSnippet = c.test_prompt
        ? c.test_prompt.replace(/\s+/g, " ").trim().slice(0, 280)
        : null;

      return {
        experiment_id: c.experiment_id,
        printed_page: c.printed_page,
        title: c.title,
        section: `${c.section_roman} — ${c.section_title}`,
        subsection: c.subsection_title,
        voi_score: voiScore,
        has_test_block: Boolean(c.has_test_block),
        cross_ref_degree: c.cross_ref_degree,
        focus_match: focusHit,
        test_prompt: promptSnippet,
      };
    });

  voiCandidates.sort((a, b) => b.voi_score - a.voi_score);
  const topVoi = voiCandidates.slice(0, maxRecs);

  if (mode === "voi_next") {
    return {
      mode,
      mcda_summary: mcdaSummary,
      top_voi_recommendations: topVoi,
    };
  }

  return {
    mode,
    mcda_summary: mcdaSummary,
    top_voi_recommendations: topVoi,
    section_profiles: mode === "diagnostic" ? sectionProfiles.filter((s) => s.epistemic_uncertainty > 0.5) : sectionProfiles,
  };
}
