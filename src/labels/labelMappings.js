import { LabelFontStyle } from '../apiValues.js';
import { AttributeType } from 'helios-network';

export const LABEL_CHANNELS = Object.freeze({
  color: 'Text color', size: 'Font size', weight: 'Font weight', style: 'Font style',
  outline: 'Outline width', outlineColor: 'Outline color',
});

export const LABEL_STYLE_VALUES = Object.freeze({
  weight: ['normal', 'bold', '100', '200', '300', '400', '500', '600', '700', '800', '900'],
  style: Object.values(LabelFontStyle),
});

function textColor(value, visuals) {
  if (typeof value === 'string' && value.trim()) return value;
  if (!(Array.isArray(value) || ArrayBuffer.isView(value)) || ![3, 4].includes(value.length)) return undefined;
  const [r, g, b, a] = visuals.toRgba(value);
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
}

// Evaluate the same channel recipes as node and edge mappers, but only for
// candidate IDs. Only ordinary JS style values may leave the WASM access scope.
export function createLabelMapping(helios) {
  const mapper = helios?.labelMapper?.toCombinedMapper();
  if (!mapper?.channels?.size) return null;
  const active = new Map([...mapper.channels].filter(([, config]) => config.type !== 'constant' || config.value != null));
  if (!active.size) return null;
  const { network, visuals } = helios;
  const names = visuals.collectAttributeNames(mapper, 'node', active).node;
  const sources = new Set([...names].filter(name => name !== '$index').map(name => visuals.normalizeLookupName(name)));
  const usesNodeColor = names.has('color');
  const namesWithoutColor = usesNodeColor ? [...names].filter(name => name !== 'color') : names;
  return {
    sources,
    usesNodeColor,
    resolve(candidates) {
      // The renderer can switch between a uniform and a WASM-backed color
      // attribute. A buffer left over from a previous mapper can be stale.
      const nodeColor = usesNodeColor ? network.__heliosVisualConfig?.node?.color : null;
      const uniform = nodeColor?.mode === 'uniform';
      const prepared = visuals.prepareNodeAttributeLookups(uniform ? namesWithoutColor : names, { allowMissing: true });
      const strings = prepared.filter(entry => entry.info?.type === AttributeType.String);
      const buffers = prepared.filter(entry => entry.info?.type !== AttributeType.String);
      const styles = new Map();
      network.withBufferAccess(() => {
        const views = visuals.resolveNodeAttributeBuffers(buffers);
        for (const { id } of candidates) {
          const attributes = visuals.buildAttributeObject(views, id);
          if (uniform) attributes.color = nodeColor.value;
          for (const { name, lookup } of strings) attributes[name] = network.getNodeStringAttribute(lookup, id);
          const value = mapper.mapItem({ id, attributes }, { index: id }, active);
          const style = {};
          if (Number.isFinite(value.size)) style.fontSizePx = Math.max(6, value.size);
          if (Number.isFinite(value.outline)) style.outlineWidth = Math.max(0, value.outline);
          if (typeof value.weight === 'string' || Number.isFinite(value.weight)) style.fontWeight = value.weight;
          if (LABEL_STYLE_VALUES.style.includes(value.style)) style.fontStyle = value.style;
          const fill = textColor(value.color, visuals);
          const outline = textColor(value.outlineColor, visuals);
          if (fill) style.fill = fill;
          if (outline) style.outlineColor = outline;
          styles.set(id, style);
        }
      });
      return styles;
    },
  };
}
