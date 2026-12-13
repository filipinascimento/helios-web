import { HeliosStatList } from '../../../src/ui/index.js';

/** Gallery entry of `HeliosStatList`. */
export default {
  id: 'stat-list',
  title: 'Stat list',
  component: HeliosStatList,
  width: 280,
  states: {
    default: { title: 'Named numbers', build: ({ el }) => el(HeliosStatList, { items: [['Nodes', 77], ['Mean', 4.5584], ['Maximum', 36], ['Missing', Number.NaN]] }) },
    actions: {
      title: 'Counts that open their table',
      build: ({ el }) => el(HeliosStatList, {
        items: [
          { name: 'Nodes', value: 77, action: () => {}, label: 'Browse 77 nodes' },
          { name: 'Edges', value: 254, action: () => {}, label: 'Browse 254 edges' },
          { name: 'Density', value: 0.0868 },
        ],
      }),
    },
  },
};
