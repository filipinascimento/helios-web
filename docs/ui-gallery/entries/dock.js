import { HeliosDock, HeliosDockResizer } from '../../../src/ui/index.js';
import panelEntry from './panel.js';
import { desk } from './workspace-desk.js';

/** Gallery entry of `HeliosDock`, with its divider. */
export default {
  id: 'dock',
  title: 'Dock',
  component: HeliosDock,
  components: [HeliosDockResizer],
  width: 920,
  settings: panelEntry.settings,
  states: {
    right: {
      title: 'One panel at the right: as tall as its content, the divider at its edge',
      build: (context) => desk(context, (workspace) => {
        workspace.open('scene', { pin: true });
      }),
    },
    stacked: {
      title: 'Two panels in one dock: one width, and the column scrolls as one',
      build: (context) => desk(context, (workspace) => {
        workspace.open('scene', { pin: true });
        workspace.open('layout', { pin: true });
        workspace.open('inspect', { pin: true });
      }, { height: 520 }),
    },
    phone: {
      title: 'A small workspace: the focused panel in a sheet, the others open behind it',
      build: (context) => desk(context, (workspace) => {
        workspace.open('layout', { place: 'left', pin: true });
        workspace.open('scene', { pin: true });
      }, { width: 390, height: 520 }),
    },
    both: {
      title: 'A dock at each side',
      build: (context) => desk(context, (workspace) => {
        workspace.open('data', { place: 'left', pin: true });
        workspace.open('scene', { pin: true, tab: 'camera' });
      }),
    },
  },
};
