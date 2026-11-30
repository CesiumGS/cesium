export interface ApiEntry {
  id: string;
  title: string;
  import: string;
  blurb: string;
}
export interface ApiGroupDefinition {
  id: string;
  entry: string;
  title: string;
  blurb: string;
}
export interface ApiGroupRule {
  entry: string;
  /** A path prefix ending in `/`, or a whole file. */
  from: string;
  group: string;
  /** The fragment in `scripts/apiGroups/rules/` that holds the rule. */
  fragment: string;
}
/** What a fragment in `scripts/apiGroups/rules/` exports. */
export interface ApiGroupFragment {
  rules?: Omit<ApiGroupRule, "fragment">[];
  overrides?: Record<string, string>;
}
export interface ApiGroupFragments {
  rules: ApiGroupRule[];
  overrides: Record<string, string>;
  overrideFragments: Record<string, string>;
  /** A rule or override two fragments both give, naming both files. */
  duplicates: string[];
}

/** Reads a folder of rule fragments (the repository's own, by default). */
export function loadGroupFragments(dir?: string): Promise<ApiGroupFragments>;

export const ENTRIES: ApiEntry[];
export const GROUPS: ApiGroupDefinition[];
export const UNMAPPED: ApiGroupDefinition;
export const RULES: ApiGroupRule[];
export const OVERRIDES: Record<string, string>;
export const OVERRIDE_FRAGMENTS: Record<string, string>;
export const FRAGMENT_DUPLICATES: string[];
