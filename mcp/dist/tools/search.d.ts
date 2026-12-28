import { z } from "zod";
export declare const SearchFiltersSchema: z.ZodOptional<z.ZodObject<{
    section_id: z.ZodOptional<z.ZodNumber>;
    subsection_id: z.ZodOptional<z.ZodNumber>;
    subject: z.ZodOptional<z.ZodString>;
    person: z.ZodOptional<z.ZodString>;
    place: z.ZodOptional<z.ZodString>;
    foreign_term: z.ZodOptional<z.ZodString>;
    has_test_block: z.ZodOptional<z.ZodBoolean>;
    exp_id_min: z.ZodOptional<z.ZodNumber>;
    exp_id_max: z.ZodOptional<z.ZodNumber>;
}, z.core.$strip>>;
export declare const SearchExperimentsInputSchema: {
    query: z.ZodString;
    filters: z.ZodOptional<z.ZodObject<{
        section_id: z.ZodOptional<z.ZodNumber>;
        subsection_id: z.ZodOptional<z.ZodNumber>;
        subject: z.ZodOptional<z.ZodString>;
        person: z.ZodOptional<z.ZodString>;
        place: z.ZodOptional<z.ZodString>;
        foreign_term: z.ZodOptional<z.ZodString>;
        has_test_block: z.ZodOptional<z.ZodBoolean>;
        exp_id_min: z.ZodOptional<z.ZodNumber>;
        exp_id_max: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    top_k: z.ZodDefault<z.ZodNumber>;
};
type Filters = z.infer<typeof SearchFiltersSchema>;
export declare function searchExperimentsHybrid(query: string, filters?: Filters, topK?: number): {
    query: string;
    fusion_method: string;
    expanded_terms: string[];
    expansion_notes: string[];
    total_candidates: number;
    results: {
        experiment_id: number;
        printed_page: number;
        pdf_page: number;
        title: string;
        section: {
            id: number;
            roman_numeral: string;
            title: string;
        };
        subsection: {
            id: number;
            title: string;
        };
        rrf_score: number;
        bm25_rank: number | null;
        bm25_score: number;
        semantic_rank: number;
        semantic_score: number;
        matched_indices: string[];
        snippet: string;
    }[];
};
export {};
