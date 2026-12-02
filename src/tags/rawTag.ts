// One label as a source gives it, before cleanup (src/tags/cleanTags.ts).
// count is a RELATIVE strength: bigger = more people chose this label for the
// song. cleanTags re-scales so the strongest kept label is 1.0, so any scale works.
export interface RawTag {
  name: string;
  count: number;
}
