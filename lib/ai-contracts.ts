export type AnalyzeResultItem = {
  search_query: string;
  source_preference?: "generic" | "brand" | "matvaretabellen" | "kassal" | "either";
  is_recipe?: boolean;
};
