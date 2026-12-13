// A 0.12 path, kept until 1.0 as a re-export (docs/ui/spec/14_compatibility.md, section 9).
// The class MappersPanel is removed; the pure helpers moved to the assignment editor and the views' helpers.
export { isSpecialNoneCategoryLabel, orderCategoricalEntries } from '../components/editors/assignments.js';
export {
  resolveCategoricalDefaultPalette,
  resolveCategoricalPaletteCatalogGroup,
  shouldShowCategoricalPaletteEntry,
} from '../views/viewHelpers.js';
