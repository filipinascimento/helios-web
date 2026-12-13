// @ts-check
// A consumer of the interface entry, resolved through the package's exports like a host would import it.
import Helios from 'helios-web';
import {
  defineHeliosUI, HeliosUI, HeliosSwitch, HeliosPanel, HeliosSceneView, SettingsBuilder, MemorySettings, UIRegistry,
  defaultRegistry, registerPanel, registerAnalysisMethod,
  HeliosVectorField, HeliosMappingBoard, HeliosAttributeList, HeliosDrawer, HeliosMenu, HeliosMenuItem,
} from 'helios-web/ui';

/** @type {string[]} */
const tags = defineHeliosUI({ only: [HeliosSwitch, 'helios-panel'] });

const helios = new Helios(null);
const ui = new HeliosUI({ helios, preset: 'studio', theme: 'dark' });
/** @type {HTMLElement | undefined} */
const mapping = ui.open('mapping', { tab: 'nodes' });
/** @type {Promise<void>} */
const ready = ui.ready;

// Reactive properties are instance properties typed from the `static properties` table.
const toggle = new HeliosSwitch();
/** @type {boolean} */
const on = toggle.value;
/** @type {string} */
const key = toggle.key;
toggle.onLabel = 'On';

// A tag the library defines is typed as its class.
/** @type {HeliosPanel} */
const panel = document.createElement('helios-panel');
/** @type {HeliosSwitch} */
const control = document.createElement('helios-switch');

const registry = new UIRegistry({ parent: defaultRegistry });
/** @type {() => void} */
const unregisterPanel = registerPanel({ id: 'lab.counts', name: 'Counts' }, registry);
/** @type {() => void} */
const unregisterMethod = registerAnalysisMethod({
  id: 'lab.degree', label: 'Degree', group: 'Structure', parameters: [],
  run: (network, params) => params,
  renderResult: (result, options) => [(options?.document ?? document).createTextNode(String(result))],
}, registry);

const settings = new MemorySettings({ 'lab.enabled': { default: true } });
settings.set('lab.enabled', false, { source: 'ui' });
const builder = new SettingsBuilder({ settings, registry });
const group = builder.group('Lab', builder.row('Enabled', control));

class MyScene extends HeliosSceneView {
  /**
   * @param {SettingsBuilder} builder
   * @param {object} context
   */
  renderShadingGroup(builder, context) {
    const shading = super.renderShadingGroup(builder, context);
    shading.append(builder.more('More', group));
    return shading;
  }
}
const scene = new MyScene();

// Members renamed so that an element class stays assignable to the DOM classes and to its base class.
const vector = new HeliosVectorField();
/** @type {boolean} */
const unit = vector.normalized;
vector.normalize();
const board = new HeliosMappingBoard();
board.sources = [{ name: 'Voltage', kind: 'number' }];
/** @type {NamedNodeMap} */
const boardAttributes = board.attributes;
const attributeList = new HeliosAttributeList();
/** @type {string[]} */
const listedNames = attributeList.listed.map((attribute) => attribute.name);
const drawer = new HeliosDrawer();
drawer.side = 'above';
// @ts-expect-error A drawer opens beside its trigger or above it.
drawer.side = 'bottom';
// A menu opens from a list of items, or from content as every popover does.
const anchor = document.createElement('button');
/** @type {HeliosMenu} */
const fromItems = HeliosMenu.open(anchor, [{ id: 'one', label: 'One' }], { label: 'Menu' });
/** @type {HeliosMenu} */
const fromContent = HeliosMenu.open(anchor, [new HeliosMenuItem()], { label: 'Menu' });

// The collections of a registry are typed by their entries.
/** @type {string | undefined} */
const closeText = registry.strings.get('panel.close');
/** @type {string | undefined} */
const toolLabel = registry.tools.get('fit')?.id;

// @ts-expect-error The value of a switch is a boolean.
toggle.value = 'yes';
// @ts-expect-error The interface has no such method.
ui.openEverything();
