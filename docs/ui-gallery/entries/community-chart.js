import { HeliosCommunityChart } from '../../../src/ui/index.js';

/** Gallery entry of `HeliosCommunityChart`. */
export default {
  id: 'community-chart',
  title: 'Community chart',
  component: HeliosCommunityChart,
  width: 280,
  states: {
    default: {
      title: 'More groups than rows',
      build: ({ el }) => el(HeliosCommunityChart, {
        summary: { groups: 11, modularity: 0.52, top: [{ id: 3, size: 21 }, { id: 0, size: 14 }, { id: 5, size: 12 }, { id: 1, size: 9 }, { id: 2, size: 9 }, { id: 8, size: 4 }] },
      }),
    },
    all: {
      title: 'Every group shown',
      build: ({ el }) => el(HeliosCommunityChart, { summary: { groups: 2, modularity: 0.31, top: [{ id: 0, size: 40 }, { id: 1, size: 37 }] } }),
    },
  },
};
