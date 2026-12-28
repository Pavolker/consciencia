import { z } from "zod";
export declare const GetExperimentInputSchema: {
    exp_id: z.ZodNumber;
    include_indices: z.ZodDefault<z.ZodBoolean>;
};
export declare function getExperiment(expId: number, includeIndices?: boolean): Record<string, unknown>;
