import { z } from "zod";
import { buildFtsMatchQuery, getDb, getTableColumns, hasDb, tableExists } from "../db.js";
const ChoiceItemSchema = z.union([
    z.string().min(1),
    z.object({
        id: z.string().optional(),
        label: z.string().min(1),
        description: z.string().optional(),
        weight: z.number().optional(),
    }),
]);
const QuestionSchema = z.object({
    id: z.string().min(1),
    noul: z.string().min(1).describe("Enunciado/conceito Noul no protocolo Jev/Laya."),
    choices: z.array(ChoiceItemSchema).min(1).describe("Lista de opções Choice."),
    domain: z.string().optional(),
});
export const ScoreDecisionModelInputSchema = {
    text: z.string().min(1).describe("Texto, relato ou evidência a ser avaliada pelo motor Dual-Process."),
    questions_schema: z
        .array(QuestionSchema)
        .min(1)
        .describe("Esquema de perguntas no formato Noul/Choice/Score compatível com Jev/Laya."),
};
function normalizeChoice(c, idx) {
    if (typeof c === "string") {
        return { id: `c_${idx + 1}`, label: c, description: "", weight: 1.0 };
    }
    return {
        id: c.id || `c_${idx + 1}`,
        label: c.label,
        description: c.description || "",
        weight: c.weight ?? 1.0,
    };
}
function tokenize(text) {
    return text
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^\p{L}\p{N}_]+/gu, " ")
        .trim()
        .split(/\s+/)
        .filter((t) => t.length >= 2);
}
function computeBm25GroundBoost(queryText) {
    if (!hasDb())
        return 0;
    try {
        const db = getDb();
        if (!tableExists("experiments_fts"))
            return 0;
        const ftsQuery = buildFtsMatchQuery(queryText);
        if (ftsQuery === '""')
            return 0;
        const ftsCols = getTableColumns("experiments_fts");
        const idCol = ftsCols.includes("experiment_id") ? "experiment_id" : "rowid";
        const row = db
            .prepare(`SELECT COUNT(*) AS hits FROM experiments_fts WHERE experiments_fts MATCH ? AND "${idCol}" IS NOT NULL`)
            .get(ftsQuery);
        const hits = row?.hits ?? 0;
        return hits > 0 ? Math.min(0.25, Math.log1p(hits) * 0.05) : 0;
    }
    catch {
        return 0;
    }
}
function softmax(logits, temperature = 1.0) {
    const scaled = logits.map((x) => x / temperature);
    const max = Math.max(...scaled);
    const exps = scaled.map((x) => Math.exp(x - max));
    const sum = exps.reduce((a, b) => a + b, 0);
    return exps.map((e) => e / (sum || 1));
}
function normalizedEntropy(probs) {
    if (probs.length <= 1)
        return 0;
    const h = -probs.reduce((acc, p) => (p > 1e-12 ? acc + p * Math.log(p) : acc), 0);
    return h / Math.log(probs.length);
}
export async function scoreWithDecisionModel(text, questionsSchema) {
    const layaUrl = process.env.LAYA_URL?.trim();
    const jevApiKey = process.env.JEV_API_KEY?.trim();
    if (layaUrl) {
        try {
            const endpoint = layaUrl.endsWith("/score") ? layaUrl : `${layaUrl.replace(/\/$/, "")}/score`;
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 8000);
            const headers = {
                "Content-Type": "application/json",
            };
            if (jevApiKey) {
                headers["Authorization"] = `Bearer ${jevApiKey}`;
                headers["X-API-Key"] = jevApiKey;
            }
            const payload = {
                text,
                questions: questionsSchema.map((q, idx) => ({
                    id: q.id,
                    index: idx,
                    Noul: q.noul,
                    Choice: q.choices.map((c, cIdx) => normalizeChoice(c, cIdx)),
                    domain: q.domain,
                })),
            };
            const res = await fetch(endpoint, {
                method: "POST",
                headers,
                body: JSON.stringify(payload),
                signal: controller.signal,
            });
            clearTimeout(timeout);
            if (res.ok) {
                const remoteData = await res.json();
                return {
                    engine: "laya-remote",
                    endpoint,
                    response: remoteData,
                };
            }
        }
        catch {
            // Fallback to local Dual-Process scorer when LAYA_URL is unreachable/offline
        }
    }
    // Local Dual-Process (System 1: Lexical/BM25 Heuristic + System 2: Softmax Calibration & Uncertainty)
    const t0 = performance.now();
    const textTokens = tokenize(text);
    const textTokenSet = new Set(textTokens);
    const textFreq = new Map();
    for (const tok of textTokens) {
        textFreq.set(tok, (textFreq.get(tok) || 0) + 1);
    }
    const s1End = performance.now();
    const s2Start = performance.now();
    const results = questionsSchema.map((q) => {
        const noulTokens = tokenize(q.noul);
        const choices = q.choices.map((c, idx) => normalizeChoice(c, idx));
        const rawScores = choices.map((ch) => {
            const choiceTokens = tokenize(`${ch.label} ${ch.description}`);
            let overlap = 0;
            for (const ct of choiceTokens) {
                if (textTokenSet.has(ct)) {
                    overlap += 1 + Math.log1p(textFreq.get(ct) || 1) * 0.5;
                }
                else if (textTokens.some((tt) => tt.startsWith(ct.slice(0, 4)) && ct.length >= 4)) {
                    overlap += 0.45;
                }
            }
            let noulContextOverlap = 0;
            for (const nt of noulTokens) {
                if (textTokenSet.has(nt))
                    noulContextOverlap += 0.2;
            }
            const dbBoost = computeBm25GroundBoost(`${q.noul} ${ch.label}`);
            const normFactor = Math.max(1, Math.sqrt(choiceTokens.length));
            return ((overlap + noulContextOverlap * 0.5) / normFactor + dbBoost) * ch.weight;
        });
        const probs = softmax(rawScores, 0.5);
        const uncertainty = Number(normalizedEntropy(probs).toFixed(4));
        const scoredChoices = choices.map((ch, idx) => ({
            id: ch.id,
            Choice: ch.label,
            raw_score: Number(rawScores[idx].toFixed(4)),
            Score: Number(probs[idx].toFixed(4)),
        }));
        const sorted = [...scoredChoices].sort((a, b) => b.Score - a.Score);
        const top1 = sorted[0];
        const top2 = sorted[1];
        const margin = top2 ? top1.Score - top2.Score : top1.Score;
        const confidence = Number(Math.min(1, Math.max(0, 1 - uncertainty * 0.7 + margin * 0.3)).toFixed(4));
        return {
            question_id: q.id,
            Noul: q.noul,
            selected_choice: top1.Choice,
            Score: top1.Score,
            confidence,
            epistemic_uncertainty: uncertainty,
            choices: scoredChoices,
        };
    });
    const s2End = performance.now();
    const meanConfidence = results.reduce((acc, r) => acc + r.confidence, 0) / Math.max(1, results.length);
    const meanUncertainty = results.reduce((acc, r) => acc + r.epistemic_uncertainty, 0) / Math.max(1, results.length);
    return {
        engine: "local-dual-process-fallback",
        laya_configured: Boolean(layaUrl),
        dual_process: {
            system1_heuristic_ms: Number((s1End - t0).toFixed(2)),
            system2_calibration_ms: Number((s2End - s2Start).toFixed(2)),
            mean_confidence: Number(meanConfidence.toFixed(4)),
            mean_epistemic_uncertainty: Number(meanUncertainty.toFixed(4)),
        },
        results,
    };
}
