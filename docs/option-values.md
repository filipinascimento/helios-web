# Named option values

Helios accepts the same strings in JavaScript, TypeScript and saved settings. Import a named value when you want your editor to list the choices.

```js
import { EdgeArrowHead, EdgeDecoration, NodeShape } from 'helios-web';

helios.edgeDecoration(EdgeDecoration.DashedArrow)
  .edgeArrowHead(EdgeArrowHead.Diamond)
  .nodeShape(NodeShape.Circle);
```

For example, `EdgeArrowHead.Diamond === 'diamond'`. To populate a picker, use `Object.values(EdgeArrowHead)` or the ordered `EDGE_ARROW_HEADS` array. Each option object is frozen. In TypeScript its name can also be used as the type of a variable.

```ts
const head: EdgeArrowHead = 'bar';
helios.edgeArrowHead(head);
```

| Setting | Named values |
| --- | --- |
| Nodes and edges | `NodeShape`, `EdgeDecoration`, `EdgeArrowHead`, `EdgeRouting`, `EdgeGeometry`, `EdgeTransparencyMode` |
| Figure export | `FigureSvgMode` |
| View and camera | `HeliosMode`, `CameraProjection`, `RendererBackend`, `PowerPreference` |
| Layout and positions | `LayoutType`, `ForceModel`, `PositionSource`, `InterpolationDurationMode` |
| Labels, legends and density | `LabelMode`, `LabelPreset`, `LabelMapperChannel`, `LabelFontStyle`, `LegendChannel`, `LegendClickAction`, `DensityInteractionFilter`, `DensityComparisonMode` |
| Shading | `AmbientOcclusionMode`, `AmbientOcclusionQuality` |
| Mapping and filtering | `MapperType`, `MapperTransform`, `EdgeEndpoint`, `ElementScope`, `FilterScope`, `FilterRuleType`, `StringFilterOperator` |
| Interaction | `SelectionMode`, `StateUpdateMode`, `InteractionPolicy`, `BehaviorId` |
| Interface | `Theme`, `InterfaceMode`, `DockSide`, `HeliosUIPanelName`, `PanelGroup` |
| Figures and network files | `FigureFormat`, `FigurePreset`, `AlphaMode`, `NetworkFormat`, `PortableNetworkOutputFormat` |
| Storage | `StorageType`, `StorageStateScope`, `StateValueType`, `ExportedStateFormat`, `PERSISTENCE_KINDS` |

For event names, use `EVENTS`. For bit masks, use `Helios.STATES` and `EDGE_DECORATION_FLAGS`. An edge can combine flags with bitwise OR, for example `EDGE_DECORATION_FLAGS.DASHED | EDGE_DECORATION_FLAGS.ARROW`.
