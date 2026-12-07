import Helios, {
  EdgeArrowHead, EdgeDecoration, NodeShape, LabelMode, EdgeGeometry,
  RendererBackend, HeliosMode, EDGE_ARROW_HEADS, EDGE_DECORATION_FLAGS, EVENTS,
  type LabelsBehaviorState,
} from 'helios-web';

const view = new Helios(null, { mode: HeliosMode.TwoD, renderer: RendererBackend.Auto });
const head: EdgeArrowHead = view.edgeArrowHead();
view.nodeShape(NodeShape.ById).edgeDecoration(EdgeDecoration.StateBits)
  .edgeArrowHead(EdgeArrowHead.Diamond).edgeArrowScale(1.5);
for (const shape of EDGE_ARROW_HEADS) view.edgeArrowHead(shape);
view.edgeArrowHead('bar').nodeShape('y').edgeDecoration('dashed-arrow');
view.edgeState([0], EDGE_DECORATION_FLAGS.ARROW, { mode: 'add' });
view.labels({ mode: LabelMode.SelectedOnly, hoverStyle: { fontWeight: 600 } });
const options: LabelsBehaviorState = view.labels();
const warm: Promise<void> = view.prewarm({ edgeGeometries: [EdgeGeometry.Quad] });
const event: 'node:hover:in' = EVENTS.NODE_HOVER_IN;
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
  type HeliosOptions, type HeliosSessionSummary, type HeliosSessionPayload,
  type HeliosVisualizationStatePayload, type CameraControlsOptions,
  type BehaviorConfigObject, type HeliosQuickControlsOptions,
} from 'helios-web';
const quickControls: HeliosQuickControlsOptions = { zoom: true };
const behaviors: BehaviorConfigObject = { labels: { mode: 'auto' } };
const config: HeliosOptions = {
  quickControls, behaviors, fileDrop: true, workspaceId: 'example',
  webglContextAttributes: { antialias: true },
  webgpuAdapterOptions: { powerPreference: 'low-power' },
  webgpuDeviceDescriptor: { requiredFeatures: [] },
  webgpuCanvasConfiguration: { alphaMode: 'opaque' },
};
const camera: CameraControlsOptions = { autoFit: true };
view.cameraControls(camera);
const nickname = (session: HeliosSessionSummary) => session.nickname;
const resume = (ui: InterfaceBehavior) => ui.resumeSession();
const restore = (storage: BrowserStorageManager | RemoteStorageManager) => storage.restoreActiveSession();
