import { z } from "zod";
export declare const UserStateSchema: z.ZodDefault<z.ZodObject<{
    answered_experiments: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodNumber>>;
    current_scores: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodNumber>>;
    known_sections: z.ZodOptional<z.ZodArray<z.ZodNumber>>;
    focus_areas: z.ZodOptional<z.ZodArray<z.ZodString>>;
    max_recommendations: z.ZodOptional<z.ZodDefault<z.ZodNumber>>;
}, z.core.$strip>>;
export declare const ConscienciogramaModeSchema: z.ZodDefault<z.ZodEnum<{
    diagnostic: "diagnostic";
    full: "full";
    mcda_profile: "mcda_profile";
    voi_next: "voi_next";
}>>;
export declare const EvaluateConscienciogramaInputSchema: {
    user_state: z.ZodDefault<z.ZodObject<{
        answered_experiments: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodNumber>>;
        current_scores: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodNumber>>;
        known_sections: z.ZodOptional<z.ZodArray<z.ZodNumber>>;
        focus_areas: z.ZodOptional<z.ZodArray<z.ZodString>>;
        max_recommendations: z.ZodOptional<z.ZodDefault<z.ZodNumber>>;
    }, z.core.$strip>>;
    mode: z.ZodDefault<z.ZodEnum<{
        diagnostic: "diagnostic";
        full: "full";
        mcda_profile: "mcda_profile";
        voi_next: "voi_next";
    }>>;
};
type UserState = z.infer<typeof UserStateSchema>;
type Mode = z.infer<typeof ConscienciogramaModeSchema>;
export declare function evaluateConscienciograma(userState?: UserState, mode?: Mode): {
    mode: "mcda_profile";
    mcda_summary: {
        sections_total: number;
        subsections_total: number;
        experiments_total: number;
        test_blocks_total: number;
        answered_experiments_count: number;
        global_coverage: number;
        mcda_conscienciometric_index: number;
    };
    section_profiles: {
        section_id: number;
        roman_numeral: string;
        title: string;
        subsection_count: number;
        experiment_count: number;
        test_block_count: number;
        answered_count: number;
        coverage: number;
        estimated_score: number;
        mcda_weight: number;
        epistemic_uncertainty: number;
        focus_match: boolean;
    }[];
    top_voi_recommendations?: undefined;
} | {
    mode: "voi_next";
    mcda_summary: {
        sections_total: number;
        subsections_total: number;
        experiments_total: number;
        test_blocks_total: number;
        answered_experiments_count: number;
        global_coverage: number;
        mcda_conscienciometric_index: number;
    };
    top_voi_recommendations: {
        experiment_id: number;
        printed_page: number;
        title: string;
        section: string;
        subsection: string;
        voi_score: number;
        has_test_block: boolean;
        cross_ref_degree: number;
        focus_match: boolean;
        test_prompt: string | null;
    }[];
    section_profiles?: undefined;
} | {
    mode: "diagnostic" | "full";
    mcda_summary: {
        sections_total: number;
        subsections_total: number;
        experiments_total: number;
        test_blocks_total: number;
        answered_experiments_count: number;
        global_coverage: number;
        mcda_conscienciometric_index: number;
    };
    top_voi_recommendations: {
        experiment_id: number;
        printed_page: number;
        title: string;
        section: string;
        subsection: string;
        voi_score: number;
        has_test_block: boolean;
        cross_ref_degree: number;
        focus_match: boolean;
        test_prompt: string | null;
    }[];
    section_profiles: {
        section_id: number;
        roman_numeral: string;
        title: string;
        subsection_count: number;
        experiment_count: number;
        test_block_count: number;
        answered_count: number;
        coverage: number;
        estimated_score: number;
        mcda_weight: number;
        epistemic_uncertainty: number;
        focus_match: boolean;
    }[];
};
export {};
