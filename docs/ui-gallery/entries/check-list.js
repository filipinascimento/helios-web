import { HeliosCheckList } from '../../../src/ui/index.js';

const COLUMNS = ['Name', 'Degree', 'Community', 'Weight'];
const FIELDS = ['Physics', 'Biology', 'Chemistry', 'Mathematics', 'Economics'];
const FIELD_COUNTS = [1204, 873, 412, 96, 3];

/** Gallery entry of `HeliosCheckList`. */
export default {
  id: 'check-list',
  title: 'Check list',
  component: HeliosCheckList,
  width: 200,
  settings: {
    'demo.columns': { type: 'vector', default: ['Name', 'Degree'], ui: { label: 'Columns', options: COLUMNS } },
  },
  states: {
    default: { title: 'Default', build: ({ el }) => el(HeliosCheckList, { label: 'Columns', options: COLUMNS, value: ['Name'] }) },
    all: { title: 'With an "all" row', build: ({ el }) => el(HeliosCheckList, { label: 'Columns', options: COLUMNS, value: ['Name', 'Weight'], allLabel: 'All columns' }) },
    least: { title: 'At least one', build: ({ el }) => el(HeliosCheckList, { label: 'Columns', options: COLUMNS, value: ['Degree'], min: 1 }) },
    most: { title: 'At most two', build: ({ el }) => el(HeliosCheckList, { label: 'Columns', options: COLUMNS, value: ['Name', 'Degree'], max: 2 }) },
    bound: { title: 'Bound to a key', build: ({ el }) => el(HeliosCheckList, { key: 'demo.columns' }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosCheckList, { label: 'Columns', options: COLUMNS, value: ['Name'], disabled: true }) },
    counts: { title: 'With counts', build: ({ el }) => el(HeliosCheckList, { label: 'Categories', options: FIELDS, value: ['Physics', 'Chemistry'], counts: FIELD_COUNTS }) },
    summary: { title: 'With the summary, All and None', build: ({ el }) => el(HeliosCheckList, { label: 'Categories', options: FIELDS, value: ['Physics', 'Biology'], counts: FIELD_COUNTS, summary: true }) },
    summaryAll: { title: 'Summary, all selected', build: ({ el }) => el(HeliosCheckList, { label: 'Categories', options: FIELDS, value: FIELDS, counts: FIELD_COUNTS, summary: true }) },
    summaryEmpty: { title: 'Summary, no choices', build: ({ el }) => el(HeliosCheckList, { label: 'Categories', options: [], value: [], summary: true }) },
  },
  contract: {
    setting: { type: 'vector', default: ['Name'], ui: { label: 'Columns', options: COLUMNS } },
    build: ({ el }, props) => el(HeliosCheckList, { label: 'Columns', options: COLUMNS, value: ['Name'], ...props }),
    role: 'group',
    name: 'Columns',
    focus: { role: 'checkbox', name: 'Degree' },
    keys: ['Space'],
    other: ['Degree', 'Weight'],
  },
};
