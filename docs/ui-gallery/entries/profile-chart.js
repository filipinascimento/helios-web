import { HeliosProfileChart } from '../../../src/ui/index.js';

const GLOBAL = [0, 1.2, 1.9, 2.4, 2.6, 2.55, 2.3, 1.8, 1.1, Number.NaN];
const LOCAL = [0, 0.9, 1.6, 2.1, 2.3, 2.35, 2.2, 1.9, 1.5, 1.2];

/** Gallery entry of `HeliosProfileChart`. */
export default {
  id: 'profile-chart',
  title: 'Profile chart',
  component: HeliosProfileChart,
  width: 280,
  states: {
    default: {
      title: 'Two series, the second dashed',
      build: ({ el }) => el(HeliosProfileChart, {
        series: [{ id: 'global', label: 'Global', values: GLOBAL }, { id: 'local', label: 'Mean per node', values: LOCAL }],
        xMax: 9,
      }),
    },
    one: { title: 'One series', build: ({ el }) => el(HeliosProfileChart, { series: [{ id: 'global', label: 'Global', values: LOCAL }] }) },
    negative: {
      title: 'Values below zero, with a gap',
      build: ({ el }) => el(HeliosProfileChart, {
        series: [{ id: 'change', label: 'Change', values: [0.4, -1250, Number.NaN, -300, 820, 12000] }],
        xLabel: 'Step',
        caption: 'Change by step',
      }),
    },
    empty: { title: 'No series', build: ({ el }) => el(HeliosProfileChart, { series: [] }) },
  },
};
