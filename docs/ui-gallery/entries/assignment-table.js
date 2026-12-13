import { HeliosAssignmentTable, HeliosSettingGroup } from '../../../src/ui/index.js';

const SHAPES = [
  { value: 'circle', label: 'Circle' }, { value: 'square', label: 'Square' }, { value: 'diamond', label: 'Diamond' },
  { value: 'triangle', label: 'Triangle' }, { value: 'star', label: 'Star' },
];

const FIELDS = [
  { id: 0, label: 'Networks', count: 14 }, { id: 1, label: 'Physics', count: 9 }, { id: 2, label: 'Biology', count: 6 },
  { id: 3, label: 'None', count: 20 }, { id: 4, label: 'Chemistry', count: 3 }, { id: 5, label: 'Economics', count: 2 },
  { id: 6, label: 'Sociology', count: 1 },
];

// Enough categories for the field "Find a category" and the windowed rows.
const MANY = Array.from({ length: 200 }, (_, id) => ({ id, label: `Kind ${String(id).padStart(3, '0')}`, count: 200 - id }));

const COLORS = ['#ef8fa7ff', '#ffaf64ff', '#bb9af7ff', '#69cdb6ff', '#78afffff', '#e0d36bff', '#9aa5b1ff'];

const inGroup = (el, props, heading = 'Category assignments') => el(HeliosSettingGroup, { heading }, el(HeliosAssignmentTable, props));

/** Gallery entry of `HeliosAssignmentTable`. */
export default {
  id: 'assignment-table',
  title: 'Assignment table',
  component: HeliosAssignmentTable,
  width: 300,
  states: {
    colors: {
      title: 'Colours per category, by frequency, the "None" category last',
      build: ({ el }) => inGroup(el, { kind: 'color', order: 'frequency', entries: FIELDS, palette: COLORS, values: { 0: '#ff6b6bff' } }),
    },
    capped: {
      title: 'A cap of 4: "None" joins the other values',
      build: ({ el }) => inGroup(el, { kind: 'color', order: 'frequency', cap: 4, entries: FIELDS, palette: COLORS }),
    },
    manual: {
      title: 'Shapes in a manual order, with the buttons that move a row and its grip',
      build: ({ el }) => inGroup(el, { kind: 'choice', choices: SHAPES, order: 'manual', manual: [2, 0, 1], entries: FIELDS.slice(0, 4) }),
    },
    many: {
      title: '200 categories: "Find a category" above the rows, and only the rows in view drawn',
      build: ({ el }) => inGroup(el, { kind: 'choice', choices: SHAPES, order: 'frequency', cap: 200, entries: MANY }),
    },
    numbers: {
      title: 'Numbers, alphabetical',
      build: ({ el }) => inGroup(el, { kind: 'number', order: 'alphabetical', entries: FIELDS.slice(0, 3), values: { 0: 4, 1: 8, 2: 12 } }),
    },
    ranges: {
      title: 'Ranges: one value below each bound and one above the last',
      build: ({ el }) => inGroup(el, { mode: 'ranges', kind: 'choice', choices: SHAPES, bounds: [2, 5], values: ['circle', 'square', 'star'], extent: [0, 10] }, 'Range assignments'),
    },
    empty: { title: 'No categories', blank: true, build: ({ el }) => el(HeliosAssignmentTable, { kind: 'color', entries: [] }) },
  },
};
