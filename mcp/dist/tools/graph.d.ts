import { z } from "zod";
export declare const RelationTypeSchema: z.ZodEnum<{
    bib_ref: "bib_ref";
    chronology: "chronology";
    cross_ref: "cross_ref";
    foreign_term: "foreign_term";
    person: "person";
    place: "place";
    subject: "subject";
    subsection: "subsection";
}>;
export declare const TraverseGraphInputSchema: {
    start_node: z.ZodUnion<readonly [z.ZodString, z.ZodObject<{
        type: z.ZodEnum<{
            bib: "bib";
            chronology: "chronology";
            experiment: "experiment";
            foreign_term: "foreign_term";
            person: "person";
            place: "place";
            subject: "subject";
        }>;
        id: z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>;
    }, z.core.$strip>]>;
    relation_types: z.ZodOptional<z.ZodArray<z.ZodEnum<{
        bib_ref: "bib_ref";
        chronology: "chronology";
        cross_ref: "cross_ref";
        foreign_term: "foreign_term";
        person: "person";
        place: "place";
        subject: "subject";
        subsection: "subsection";
    }>>>;
    max_hops: z.ZodDefault<z.ZodNumber>;
};
type RelationType = z.infer<typeof RelationTypeSchema>;
type NodeType = "experiment" | "subject" | "person" | "place" | "bib" | "foreign_term" | "chronology";
interface GraphNode {
    key: string;
    type: NodeType;
    id: number;
    label: string;
    hop: number;
}
interface GraphEdge {
    from: string;
    to: string;
    relation: RelationType;
    meta?: string;
}
export declare function traverseGraph(startInput: z.infer<typeof TraverseGraphInputSchema.start_node>, relationTypes?: RelationType[], maxHops?: number): {
    start_node: GraphNode;
    max_hops: number;
    relation_types: ("bib_ref" | "chronology" | "cross_ref" | "foreign_term" | "person" | "place" | "subject" | "subsection")[];
    node_count: number;
    edge_count: number;
    nodes: GraphNode[];
    edges: GraphEdge[];
};
export {};
