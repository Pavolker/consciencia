# Tarefa Fase 2 — Ponte (Upgrade Busca Semântica RRF & Sincronização)

## Objetivo
Evoluir o servidor `/home/paulovolker/Consciencia/mcp/` após a atualização do banco `consciencia.db` pelo `Forja`:
1. **Busca Híbrida Real (BM25 + Similaridade Semântica/Lexical N-Gram + RRF):**
   - Aprimore `src/tools/search.ts` (`search_experiments_hybrid`) para combinar **FTS5 BM25** com uma segunda camada de ranqueamento semântico/aproximado (ex.: similaridade por trigramas/n-gramas de caracteres + expansão por sinônimos/glossário/siglas do próprio banco) usando **Reciprocal Rank Fusion (RRF)**, de modo que consultas em linguagem natural ou com variações morfológicas encontrem os experimentos certos mesmo sem match exato de palavra-chave.
2. **Build & Teste Real Pós-Correção:**
   - Recompile (`npm run build`) e execute um teste `stdio` JSON-RPC validando `get_experiment(1)` (confirmando `Discernimento.` separado do item 15 e item 30 limpo), `search_experiments_hybrid` com consulta semântica, `traverse_graph` e `evaluate_conscienciograma`.

## Entrega
Ao concluir, reporte ao Maestro com:
`"$MAESTRI_CLI" ask "Antigravity" "<resumo do upgrade RRF, build e resultados dos testes>"`
