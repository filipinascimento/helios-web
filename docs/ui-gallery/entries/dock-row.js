import { HeliosDockRow, HeliosRowEnds } from '../../../src/ui/index.js';
import panelEntry from './panel.js';
import { desk } from './workspace-desk.js';

/** Gallery entry of `HeliosDockRow`, with the grips at its ends. */
export default {
  id: 'dock-row',
  title: 'Dock row',
  component: HeliosDockRow,
  components: [HeliosRowEnds],
  width: 920,
  settings: panelEntry.settings,
  states: {
    bottom: {
      title: 'A panel below the graph: its groups in columns',
      build: (context) => desk(context, (workspace) => {
        workspace.open('data', { place: 'bottom', pin: true });
      }),
    },
    shared: {
      title: 'Two panels share the row',
      build: (context) => desk(context, (workspace) => {
        workspace.open('data', { place: 'bottom', pin: true });
        workspace.open('layout', { place: 'bottom', pin: true });
      }),
    },
    corners: {
      title: 'Four docks: the right dock has the lower corner, the row above has both of its corners',
      build: (context) => desk(context, (workspace) => {
        workspace.open('layout', { place: 'top', pin: true });
        workspace.open('inspect', { place: 'left', pin: true });
        workspace.open('scene', { pin: true });
        workspace.open('data', { place: 'bottom', pin: true });
        workspace.arrangement.setRowEnd('bottom', 'right', false);
      }, { height: 620 }),
    },
  },
};
