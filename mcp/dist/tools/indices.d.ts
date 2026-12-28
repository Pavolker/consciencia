import { z } from "zod";
export declare const IndexTypeSchema: z.ZodEnum<{
    acronyms: "acronyms";
    bibliography: "bibliography";
    chronology: "chronology";
    foreign_terms: "foreign_terms";
    general: "general";
    glossary: "glossary";
    persons: "persons";
    places: "places";
    sections: "sections";
    subjects: "subjects";
    subsections: "subsections";
}>;
export declare const QueryIndexInputSchema: {
    index_type: z.ZodEnum<{
        acronyms: "acronyms";
        bibliography: "bibliography";
        chronology: "chronology";
        foreign_terms: "foreign_terms";
        general: "general";
        glossary: "glossary";
        persons: "persons";
        places: "places";
        sections: "sections";
        subjects: "subjects";
        subsections: "subsections";
    }>;
    term: z.ZodString;
};
type IndexType = z.infer<typeof IndexTypeSchema>;
export declare function queryIndex(indexType: IndexType, term: string, limit?: number): {
    index_type: "sections";
    term: string;
    count: number;
    entries: Record<string, import("node:sqlite").SQLOutputValue>[];
} | {
    index_type: "subsections";
    term: string;
    count: number;
    entries: Record<string, import("node:sqlite").SQLOutputValue>[];
} | {
    index_type: "general";
    term: string;
    count: number;
    entries: Record<string, import("node:sqlite").SQLOutputValue>[];
} | {
    index_type: "glossary";
    term: string;
    count: number;
    entries: Record<string, import("node:sqlite").SQLOutputValue>[];
} | {
    index_type: "acronyms";
    term: string;
    count: number;
    entries: Record<string, import("node:sqlite").SQLOutputValue>[];
} | {
    index_type: "bibliography";
    term: string;
    count: number;
    entries: {
        experiment_ids: number[];
    }[];
} | {
    index_type: "foreign_terms";
    term: string;
    count: number;
    entries: {
        experiment_ids: number[];
    }[];
} | {
    index_type: "chronology";
    term: string;
    count: number;
    entries: {
        experiment_ids: number[];
    }[];
} | {
    index_type: "persons";
    term: string;
    count: number;
    entries: {
        experiment_ids: number[];
    }[];
} | {
    index_type: "places";
    term: string;
    count: number;
    entries: {
        experiment_ids: number[];
    }[];
} | {
    index_type: "subjects";
    term: string;
    count: number;
    entries: {
        experiment_ids: number[];
    }[];
};
export {};
