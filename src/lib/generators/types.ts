import type { MemberDraft, Params, ProfileLite } from "../types";

export type ParamField =
  | {
      key: string;
      label: string;
      type: "number";
      unit: "mm" | "kom";
      min: number;
      max: number;
      step: number;
      default: number;
      help?: string;
    }
  | { key: string; label: string; type: "profile"; default: string; help?: string }
  | {
      key: string;
      label: string;
      type: "select";
      options: { value: string; label: string }[];
      default: string;
      help?: string;
    }
  | { key: string; label: string; type: "boolean"; default: boolean; help?: string };

export interface GeneratedItem {
  catalogCode: string;
  quantity: number;
}

export interface GeneratorResult {
  members: MemberDraft[];
  items: GeneratedItem[];
  laborHours: number;
  /** Notes for the fabricator, e.g. actual computed spacing. */
  notes: string[];
}

export interface GeneratorContext {
  profile: (code: string) => ProfileLite;
}

export interface Generator {
  key: string;
  name: string;
  category: string;
  description: string;
  fields: ParamField[];
  generate: (params: Params, ctx: GeneratorContext) => GeneratorResult;
}
