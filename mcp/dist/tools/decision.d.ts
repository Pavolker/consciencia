import { z } from "zod";
declare const QuestionSchema: z.ZodObject<{
    id: z.ZodString;
    noul: z.ZodString;
    choices: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
        id: z.ZodOptional<z.ZodString>;
        label: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        weight: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>]>>;
    domain: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export declare const ScoreDecisionModelInputSchema: {
    text: z.ZodString;
    questions_schema: z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        noul: z.ZodString;
        choices: z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
            id: z.ZodOptional<z.ZodString>;
            label: z.ZodString;
            description: z.ZodOptional<z.ZodString>;
            weight: z.ZodOptional<z.ZodNumber>;
        }, z.core.$strip>]>>;
        domain: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>;
};
type QuestionInput = z.infer<typeof QuestionSchema>;
export declare function scoreWithDecisionModel(text: string, questionsSchema: QuestionInput[]): Promise<{
    engine: string;
    endpoint: string;
    response: any;
    laya_configured?: undefined;
    dual_process?: undefined;
    results?: undefined;
} | {
    endpoint?: undefined;
    response?: undefined;
    engine: string;
    laya_configured: boolean;
    dual_process: {
        system1_heuristic_ms: number;
        system2_calibration_ms: number;
        mean_confidence: number;
        mean_epistemic_uncertainty: number;
    };
    results: {
        question_id: string;
        Noul: string;
        selected_choice: string;
        Score: number;
        confidence: number;
        epistemic_uncertainty: number;
        choices: {
            id: string;
            Choice: string;
            raw_score: number;
            Score: number;
        }[];
    }[];
}>;
export {};
