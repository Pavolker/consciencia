import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { safeJsonResponse } from "./db.js";
import {
  EvaluateConscienciogramaInputSchema,
  evaluateConscienciograma,
} from "./tools/conscienciograma.js";
import {
  ScoreDecisionModelInputSchema,
  scoreWithDecisionModel,
} from "./tools/decision.js";
import { GetExperimentInputSchema, getExperiment } from "./tools/experiment.js";
import { TraverseGraphInputSchema, traverseGraph } from "./tools/graph.js";
import { QueryIndexInputSchema, queryIndex } from "./tools/indices.js";
import {
  SearchExperimentsInputSchema,
  searchExperimentsHybrid,
} from "./tools/search.js";

const server = new McpServer({
  name: "consciencia-mcp",
  version: "1.0.0",
});

function handleError(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({ error: message }, null, 2),
      },
    ],
  };
}

server.tool(
  "search_experiments_hybrid",
  "Busca híbrida FTS5 (BM25) + scoring estrutural por seção, subseção e índices nos 700 Experimentos da Conscienciologia.",
  SearchExperimentsInputSchema,
  async ({ query, filters, top_k }) => {
    try {
      return safeJsonResponse(searchExperimentsHybrid(query, filters, top_k));
    } catch (err) {
      return handleError(err);
    }
  }
);

server.tool(
  "get_experiment",
  "Retorna a ficha 1:1 completa de um experimento (1..700), blocos, itens numerados e todos os índices vinculados.",
  GetExperimentInputSchema,
  async ({ exp_id, include_indices }) => {
    try {
      return safeJsonResponse(getExperiment(exp_id, include_indices));
    } catch (err) {
      return handleError(err);
    }
  }
);

server.tool(
  "query_index",
  "Consulta qualquer um dos 11 índices do livro (seções, subseções, índice geral, glossário, siglas, bibliografia, estrangeirismos, cronológico, onomástico, geográfico e remissivo).",
  QueryIndexInputSchema,
  async ({ index_type, term }) => {
    try {
      return safeJsonResponse(queryIndex(index_type, term));
    } catch (err) {
      return handleError(err);
    }
  }
);

server.tool(
  "traverse_graph",
  "Travessia multi-hop pelas tabelas relacionais (V. Página, V. Bib., assuntos, pessoas, lugares, estrangeirismos, cronologia e subseção).",
  TraverseGraphInputSchema,
  async ({ start_node, relation_types, max_hops }) => {
    try {
      return safeJsonResponse(traverseGraph(start_node, relation_types, max_hops));
    } catch (err) {
      return handleError(err);
    }
  }
);

server.tool(
  "score_with_decision_model",
  "Adaptador Dual-Process compatível com protocolo Jev/Laya (Noul/Choice/Score) via endpoint LAYA_URL/JEV_API_KEY com fallback local determinístico/BM25.",
  ScoreDecisionModelInputSchema,
  async ({ text, questions_schema }) => {
    try {
      return safeJsonResponse(await scoreWithDecisionModel(text, questions_schema));
    } catch (err) {
      return handleError(err);
    }
  }
);

server.tool(
  "evaluate_conscienciograma",
  "Motor de decisão VoI + MCDA sobre as 40 seções, 100 subseções e 227 blocos Teste. do Conscienciograma.",
  EvaluateConscienciogramaInputSchema,
  async ({ user_state, mode }) => {
    try {
      return safeJsonResponse(evaluateConscienciograma(user_state, mode));
    } catch (err) {
      return handleError(err);
    }
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("consciencia-mcp server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error in consciencia-mcp:", err);
  process.exit(1);
});
