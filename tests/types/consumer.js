// @ts-check
import Helios, {
  AreaSelectionTool, EdgeArrowHead, EdgeDecoration, NodeShape, LabelMode, LabelMapperChannel, LabelFontStyle, LabelOutlineColor, EdgeGeometry,
  RendererBackend, HeliosMode, EDGE_ARROW_HEADS, EDGE_DECORATION_FLAGS, EVENTS,
} from 'helios-web';

const view = new Helios(null, { mode: HeliosMode.TwoD, renderer: RendererBackend.Auto });
/** @type {import('helios-web').EdgeArrowHead} */
const head = view.edgeArrowHead();
view.labelMapper.channel(LabelMapperChannel.Size).from('score').linear([0, 1], [10, 24]).done();
view.labelMapper.channel('style').constant(LabelFontStyle.Italic).done();
view.labelMapper.channel('outlineColor').constant(LabelOutlineColor.AutoContrast).done();
// @ts-expect-error Font family is a shared label setting.
view.labelMapper.channel('fontFamily');
view.nodeShape(NodeShape.ById).edgeDecoration(EdgeDecoration.StateBits)
  .edgeArrowHead(EdgeArrowHead.Diamond).edgeArrowScale(1.5);
for (const shape of EDGE_ARROW_HEADS) view.edgeArrowHead(shape);
view.edgeArrowHead('bar').nodeShape('y').edgeDecoration('dashed-arrow');
view.edgeState([0], EDGE_DECORATION_FLAGS.ARROW, { mode: 'add' });
view.labels({ mode: LabelMode.SelectedOnly, hoverStyle: { fontWeight: 600 } });
/** @type {import('helios-web').LabelsBehaviorState} */
const options = view.labels();
/** @type {Promise<void>} */
const warm = view.prewarm({ edgeGeometries: [EdgeGeometry.Quad] });
/** @type {'node:hover:in'} */
const event = EVENTS.NODE_HOVER_IN;
// @ts-expect-error Unknown arrowhead.
view.edgeArrowHead('circle');
// @ts-expect-error The scale must be numeric.
view.edgeArrowScale('2');
// @ts-expect-error This label option was removed.
view.labels({ selectionMode: 'ranked' });
// @ts-expect-error Constants are immutable.
EdgeArrowHead.Bar = 'triangle';

// Existing behavior, storage and camera contracts must survive regeneration.
import {
  BrowserStorageManager, RemoteStorageManager, InterfaceBehavior,
} from 'helios-web';
/** @type {import('helios-web').HeliosQuickControlsOptions} */
const quickControls = { zoom: true, areaSelection: true };
/** @type {import('helios-web').BehaviorConfigObject} */
const behaviors = { labels: { mode: 'auto' } };
/** @type {import('helios-web').HeliosOptions} */
const config = {
  quickControls, behaviors, fileDrop: true, workspaceId: 'example',
  webglContextAttributes: { antialias: true },
  webgpuAdapterOptions: { powerPreference: 'low-power' },
  webgpuDeviceDescriptor: { requiredFeatures: [] },
  webgpuCanvasConfiguration: { alphaMode: 'opaque' },
};
/** @type {import('helios-web').CameraControlsOptions} */
const camera = { autoFit: true };
view.cameraControls(camera);
/** @param {import('helios-web').HeliosSessionSummary} session */
const nickname = (session) => session.nickname;
/** @param {InterfaceBehavior} ui */
const resume = (ui) => ui.resumeSession();
/** @param {BrowserStorageManager | RemoteStorageManager} storage */
const restore = (storage) => storage.restoreActiveSession();

view.density({ enabled: true, property: 'Uniform', bandwidth: 10, weight: 25, qualityScale: 0.45 }).densityWeight();

view.interactionCursors({ pan: 'move', hoverMoveNode: 'move', hoverEdge: false }).interactionCursors(true);
// @ts-expect-error Unknown action
view.interactionCursors({ panning: 'move' });

const node = view.editing(true).addNode({ position: [0, 0, 0] });
const edge = view.addEdge(node, node);
const inspected = view.inspectElement('edge', edge);
if (inspected?.scope === 'edge') console.log(inspected.source, inspected.target);
const { nodes: removedNodes, edges: removedEdges } = view.deleteSelection();
view.behavior.selection.areaTool(AreaSelectionTool.Lasso);
view.behavior.selection.selectArea({ rectangle: [0, 0, 50, 50] }, { mode: 'add' });
