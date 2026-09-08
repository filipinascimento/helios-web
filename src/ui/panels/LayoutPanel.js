import { EVENTS } from '../../Helios.js';
import { createToggleControl } from '../controls/createToggleControl.js';
import { createAlignedRowEl } from '../controls/createAlignedRowEl.js';
import { createDirtyIndicator } from '../controls/createDirtyIndicator.js';
import { SuggestedSliderControls } from '../controls/SuggestedSliderControls.js';
import { LogSliderControls } from '../controls/LogSliderControls.js';
import { LAYOUT_PANEL_SCHEMA, humanizeControlLabel } from './panelSchema.js';

const CURRENT_POSITION_ATTRIBUTE = '_helios_visuals_position';

function toFinite(value, fallback = null) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function formatDisplayNumber(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '—';
  const abs = Math.abs(numeric);
  if (abs >= 1000) return numeric.toFixed(0);
  if (abs >= 100) return numeric.toFixed(1);
  if (abs >= 10) return numeric.toFixed(2);
  if (abs >= 1) return numeric.toFixed(3);
  if (abs >= 0.01) return numeric.toFixed(4);
  return numeric.toExponential(2);
}

function formatBindingValue(binding, value) {
  if (typeof binding?.format === 'function') {
    try {
      return String(binding.format(value));
    } catch (_) {
      return String(value ?? '—');
    }
  }
  if (typeof value === 'number') return formatDisplayNumber(value);
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  if (value == null || value === '') return '—';
  return String(value);
}

function clampNumber(value, min, max) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  let next = numeric;
  const minValue = resolveFiniteBound(min, null);
  const maxValue = resolveFiniteBound(max, null);
  if (Number.isFinite(minValue)) next = Math.max(minValue, next);
  if (Number.isFinite(maxValue)) next = Math.min(maxValue, next);
  return next;
}

function resolveFiniteBound(primary, fallback = null) {
  if (primary == null || primary === '') {
    if (fallback == null || fallback === '') return null;
    const fallbackNumeric = Number(fallback);
    return Number.isFinite(fallbackNumeric) ? fallbackNumeric : null;
  }
  const numeric = Number(primary);
  if (Number.isFinite(numeric)) return numeric;
  if (fallback == null || fallback === '') return null;
  const fallbackNumeric = Number(fallback);
  return Number.isFinite(fallbackNumeric) ? fallbackNumeric : null;
}

function usesLogScale(binding) {
  return binding?.scale === 'log';
}

function scopeForStatePath(path) {
  const parts = String(path ?? '').split('.').filter(Boolean);
  if (parts.length >= 2) return `${parts[0]}.${parts[1]}`;
  return parts[0] ?? '';
}

function collectStateKeys(detail = {}) {
  const keys = [];
  if (typeof detail.storageKey === 'string') keys.push(detail.storageKey);
  if (typeof detail.stateKey === 'string') keys.push(detail.stateKey);
  if (Array.isArray(detail.storageKeys)) {
    for (const key of detail.storageKeys) if (typeof key === 'string') keys.push(key);
  }
  if (Array.isArray(detail.stateKeys)) {
    for (const key of detail.stateKeys) if (typeof key === 'string') keys.push(key);
  }
  return keys;
}

function stateKeyMatchesTarget(key, target) {
  if (!key || !target) return false;
  return key === target || key.startsWith(`${target}.`) || target.startsWith(`${key}.`);
}

function layoutEventTargetsPath(detail = {}, path = '') {
  const keys = collectStateKeys(detail);
  if (!keys.length) return false;
  return keys.some((key) => (
    stateKeyMatchesTarget(key, path)
    || stateKeyMatchesTarget(key, `behaviors.${path}`)
  ));
}

function formatInputNumber(value, binding) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '';
  if (binding?.notation === 'scientific') {
    return numeric.toExponential(2);
  }
  const step = Number(binding?.step);
  if (Number.isFinite(step) && step >= 1) {
    return String(Math.round(numeric));
  }
  return String(Number(numeric.toFixed(6)));
}

function formatHistoryValue(value, scale = 'linear') {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  if (scale === 'log') {
    return Math.log10(Math.max(1e-6, numeric));
  }
  return numeric;
}

function resolveHistoryBound(bound) {
  const raw = typeof bound === 'function' ? bound() : bound;
  const numeric = Number(raw);
  return Number.isFinite(numeric) ? numeric : null;
}

export function buildSparklinePath(samples, width, height, scale = 'linear', bounds = null) {
  const values = samples
    .map((sample) => Number(sample))
    .filter((sample) => Number.isFinite(sample));
  if (!values.length) return '';

  const transformed = values
    .map((sample) => formatHistoryValue(sample, scale))
    .filter((sample) => Number.isFinite(sample));
  if (!transformed.length) return '';

  const boundMin = resolveHistoryBound(bounds?.min);
  const boundMax = resolveHistoryBound(bounds?.max);
  const min = Number.isFinite(boundMin)
    ? formatHistoryValue(boundMin, scale)
    : Math.min(...transformed);
  const max = Number.isFinite(boundMax)
    ? formatHistoryValue(boundMax, scale)
    : Math.max(...transformed);
  const span = Math.max(1e-9, max - min);
  if (transformed.length === 1) {
    const normalized = span <= 1e-9 ? 0.5 : Math.max(0, Math.min(1, (transformed[0] - min) / span));
    const y = height - (normalized * height);
    return `M 0 ${y.toFixed(2)}`;
  }
  return transformed.map((value, index) => {
    const x = (index / Math.max(1, transformed.length - 1)) * width;
    const normalized = span <= 1e-9 ? 0.5 : Math.max(0, Math.min(1, (value - min) / span));
    const y = height - (normalized * height);
    return `${index === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`;
  }).join(' ');
}

function createPlayIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.classList.add('helios-ui-button__icon');

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M8 5.5v13l10-6.5z');
  path.setAttribute('fill', 'currentColor');
  path.setAttribute('stroke', 'none');

  svg.appendChild(path);
  return svg;
}

function createPauseIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.classList.add('helios-ui-button__icon');

  for (const x of [7, 13]) {
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', String(x));
    rect.setAttribute('y', '5.5');
    rect.setAttribute('width', '4');
    rect.setAttribute('height', '13');
    rect.setAttribute('rx', '0.75');
    rect.setAttribute('fill', 'currentColor');
    svg.appendChild(rect);
  }

  return svg;
}

function createStatusSpinnerIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.classList.add('helios-ui-layout__status-spinner');

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M21 12a9 9 0 1 1-3.1-6.8');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');

  svg.appendChild(path);
  return svg;
}

function subscribe(helios, eventName, handler) {
  if (!helios || typeof handler !== 'function') return () => {};
  if (typeof helios.on === 'function') {
    return helios.on(eventName, handler) ?? (() => {});
  }
  if (typeof helios.addEventListener === 'function') {
    helios.addEventListener(eventName, handler);
    return () => helios.removeEventListener(eventName, handler);
  }
  return () => {};
}

export class LayoutPanel {
  constructor(ui, options = {}) {
    this.ui = ui;
    this.options = options;
  }

  create() {
    const helios = this.ui.helios ?? null;
    const scheduler = helios?.scheduler ?? null;
    const content = document.createElement('div');
    const layoutBehavior = helios?.behavior?.layout ?? helios?.useBehavior?.('layout');
    const storage = helios?.storage ?? null;
    const stateManager = helios?.states ?? storage;

    if (!helios || !layoutBehavior) {
      const placeholder = document.createElement('div');
      placeholder.className = 'helios-ui-label__hint';
      placeholder.textContent = this.options.placeholder ?? 'Layout controls require LayoutBehavior.';
      const { row } = createAlignedRowEl({
        title: this.options.placeholderTitle ?? 'Status',
        controls: placeholder,
      });
      content.appendChild(row);
      return this.ui.createPanel({
        id: this.options.id ?? 'helios-ui-layout',
        title: this.options.title ?? 'Layout',
        position: this.options.position ?? { x: 16, y: 360 },
        dock: this.options.dock ?? 'top-right',
      content,
      });
    }

    const controlsByKey = new Map();
    const parameterEntryCleanups = new Map();
    const staticIndicatorCleanups = new Set();
    let currentDescriptorKey = null;
    let lastChoiceSignature = null;
    let lastPositionChoiceSignature = null;
    let selectedPositionAttribute = layoutBehavior.positionAttribute?.() ?? CURRENT_POSITION_ATTRIBUTE;
    const getCurrentDescriptor = () => layoutBehavior.descriptor?.() ?? {
      key: 'static',
      label: 'Static',
      dynamic: false,
      bindings: [],
    };
    const setText = (element, value) => {
      const next = String(value ?? '');
      if (element && element.textContent !== next) element.textContent = next;
    };
    const setAttributeIfChanged = (element, name, value) => {
      if (!element) return;
      const next = String(value ?? '');
      const current = typeof element.getAttribute === 'function'
        ? element.getAttribute(name)
        : element.attributes?.get?.(String(name));
      if (current !== next) element.setAttribute(name, next);
    };
    const setDatasetIfChanged = (element, key, value) => {
      if (!element?.dataset) return;
      const next = String(value ?? '');
      if (element.dataset[key] !== next) element.dataset[key] = next;
    };
    const setDisplayIfChanged = (element, value) => {
      if (element && element.style.display !== value) element.style.display = value;
    };

    const layoutSelect = document.createElement('select');
    layoutSelect.className = 'helios-ui-select';

    const positionAttributeSelect = document.createElement('select');
    positionAttributeSelect.className = 'helios-ui-select';

    const statusControls = document.createElement('div');
    statusControls.className = 'helios-ui-layout__status-shell';

    const statusVisual = document.createElement('div');
    statusVisual.className = 'helios-ui-layout__status-visual';

    const statusSparkline = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    statusSparkline.setAttribute('viewBox', '0 0 120 24');
    statusSparkline.setAttribute('preserveAspectRatio', 'none');
    statusSparkline.classList.add('helios-ui-layout__sparkline', 'helios-ui-layout__sparkline--status');

    const statusSparklinePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    statusSparklinePath.setAttribute('fill', 'none');
    statusSparklinePath.setAttribute('vector-effect', 'non-scaling-stroke');
    statusSparkline.appendChild(statusSparklinePath);

    const statusTempLabel = document.createElement('div');
    statusTempLabel.className = 'helios-ui-layout__status-temp';
    statusTempLabel.textContent = 'Temp.';

    const statusBadge = document.createElement('div');
    statusBadge.className = 'helios-ui-layout__status-badge';

    const statusSpinner = createStatusSpinnerIcon();
    const statusText = document.createElement('span');
    statusText.className = 'helios-ui-layout__status-text';

    statusBadge.appendChild(statusSpinner);
    statusBadge.appendChild(statusText);
    statusVisual.appendChild(statusSparkline);
    statusVisual.appendChild(statusTempLabel);
    statusVisual.appendChild(statusBadge);

    const runButton = document.createElement('button');
    runButton.type = 'button';
    runButton.className = 'helios-ui-layout__status-button';

    const runButtonIconWrap = document.createElement('span');
    runButtonIconWrap.className = 'helios-ui-layout__status-button-icon';

    statusControls.appendChild(statusVisual);
    statusControls.appendChild(runButton);

    const pauseOnInteractionToggle = createToggleControl({
      checked: layoutBehavior.pauseOnInteraction?.() === true,
      onLabel: 'On',
      offLabel: 'Off',
      ariaLabel: 'Pause layout on manual camera input',
    });
    pauseOnInteractionToggle.dataset.testid = 'controls-layout-pause-on-input';

    const bindingsRoot = document.createElement('div');
    bindingsRoot.className = 'helios-ui-layout__bindings';

    let statusBinding = null;
    let statusHistory = [];
    let lastStatusSampleAt = Number.NEGATIVE_INFINITY;

    const persistenceScopeForLayoutPath = (path, fallback = 'network') => (
      path === 'layout.running' ? 'session' : fallback
    );
    const storageEntryForKey = (path) => stateManager?.entry?.(path) ?? null;
    const storageValueForKey = (path, fallback = null) => {
      const entry = storageEntryForKey(path);
      const value = stateManager?.get?.(path, undefined);
      return value === undefined ? (entry?.default ?? fallback) : value;
    };
    const bindingTypeForStorage = (binding) => {
      if (binding?.type === 'boolean') return 'boolean';
      if (binding?.type === 'select') return 'string';
      if (binding?.type === 'number') return 'number';
      return 'object';
    };
    const bindingLabel = (binding) => (
      (typeof binding?.label === 'string' && binding.label.trim())
        ? binding.label.trim()
        : humanizeControlLabel(binding?.key)
    );
    const bindingUiForStorage = (binding) => ({
      label: bindingLabel(binding),
      controller: binding?.type === 'select'
        ? 'select'
        : (binding?.type === 'boolean' ? 'toggle' : (binding?.type === 'number' ? 'slider' : 'auto')),
      min: binding?.min ?? binding?.sliderMin ?? null,
      max: binding?.max ?? binding?.sliderMax ?? null,
      step: binding?.step ?? binding?.inputStep ?? null,
      inputMin: binding?.inputMin ?? null,
      inputMax: Object.prototype.hasOwnProperty.call(binding ?? {}, 'inputMax') ? binding.inputMax : null,
      sliderMin: binding?.sliderMin ?? null,
      sliderMax: binding?.sliderMax ?? null,
      scale: binding?.scale ?? null,
      options: binding?.options ?? null,
      debounceMs: 220,
    });
    const registerLayoutPersistenceKey = (path, options = {}) => {
      if (storageEntryForKey(path)) return null;
      const scope = options.persistenceScope ?? options.scope ?? persistenceScopeForLayoutPath(path);
      const debounceMs = options.debounceMs ?? (path.startsWith('layout.parameters.') ? 220 : 150);
      const registerOptions = {
        scope,
        debounceMs,
        metadata: options.metadata ?? {},
      };
      if (Object.prototype.hasOwnProperty.call(options, 'defaultValue')) {
        registerOptions.defaultValue = options.defaultValue;
      }
      return this.ui.registerStateControl?.(path, registerOptions)
        ?? this.ui._registerStateKey?.(path, registerOptions);
    };
    const createStateIndicator = (path = '', indicatorScope = null, options = {}) => {
      if (this.ui.persistenceIndicators === false) return null;
      if (path) registerLayoutPersistenceKey(path, options);
      const resolvedIndicatorScope = indicatorScope ?? scopeForStatePath(path);
      return this.ui.createStateIndicator?.(path, resolvedIndicatorScope, { register: false })
        ?? createDirtyIndicator({
          helios,
          path,
          scope: resolvedIndicatorScope,
      });
    };
    const persistLayoutValue = (path, value, options = {}) => {
      const scope = options.scope ?? persistenceScopeForLayoutPath(path);
      const debounceMs = options.debounceMs ?? (path.startsWith('layout.parameters.') ? 220 : 150);
      if (typeof stateManager?.set === 'function' && storageEntryForKey(path)) {
        stateManager.set(path, value, {
          scope,
          source: 'ui',
          reason: options.reason ?? 'layout-control',
          journal: false,
        });
        return;
      }
      registerLayoutPersistenceKey(path, { scope, debounceMs, metadata: options.metadata ?? {} });
      const writer = this.ui.writeStateControl ?? this.ui._writeStateValue;
      writer?.call(this.ui, path, value, {
        scope,
        source: 'ui',
        reason: options.reason ?? 'layout-control',
        debounceMs,
      });
    };
    const registerLayoutParameterEntry = (binding) => {
      const key = typeof binding?.key === 'string' ? binding.key.trim() : '';
      if (!key || !stateManager || typeof stateManager.register !== 'function') return null;
      const path = `layout.parameters.${key}`;
      if (storageEntryForKey(path)) return null;
      const cleanup = stateManager.register(this, 'behaviors.layout', {
        [`parameters.${key}`]: {
          description: binding.hint ?? `Layout parameter ${key}.`,
          default: binding.get?.(),
          type: bindingTypeForStorage(binding),
          scope: 'workspace',
          aliases: [path],
          ui: bindingUiForStorage(binding),
          getter: () => layoutBehavior.parameter?.(key),
          setter: (value) => layoutBehavior.parameter?.(key, value, { silent: true }),
          subscribe: (notify) => layoutBehavior.on?.('change', (event) => {
            const detail = event?.detail ?? {};
            const changedKey = detail.key ?? null;
            const changedKeys = Array.isArray(detail.keys) ? detail.keys : [];
            if (changedKey && changedKey !== key) return;
            if (changedKeys.length && !changedKeys.includes(key)) return;
            if (!changedKey && !changedKeys.length && !layoutEventTargetsPath(detail, path)) return;
            notify(undefined, detail);
          }),
        },
      });
      if (typeof cleanup === 'function') parameterEntryCleanups.set(path, cleanup);
      if (stateManager.status?.(path, { ignorePersistence: true })?.hasOverride === true) {
        const restored = storageValueForKey(path, undefined);
        if (restored !== undefined) layoutBehavior.parameter?.(key, restored, { silent: true });
      }
      return cleanup;
    };
    const syncLayoutParameterEntries = (descriptor) => {
      for (const binding of descriptor?.bindings ?? []) {
        const key = typeof binding?.key === 'string' ? binding.key.trim() : '';
        if (!key || binding.type === 'display') continue;
        registerLayoutParameterEntry(binding);
      }
    };

    const trackStaticIndicator = (indicator) => {
      if (indicator?.destroy) staticIndicatorCleanups.add(() => indicator.destroy());
      return indicator;
    };

    const layoutRow = createAlignedRowEl({
      title: 'Layout',
      controls: layoutSelect,
      dirtyIndicator: trackStaticIndicator(createStateIndicator('layout.layoutType', 'layout', {
        defaultValue: storageEntryForKey('layout.layoutType')?.default ?? getCurrentDescriptor().key,
      })),
    });
    content.appendChild(layoutRow.row);

    const sourceRow = createAlignedRowEl({
      title: 'Set from',
      hint: 'Copies a numeric 2D/3D node attribute into the current layout positions.',
      controls: positionAttributeSelect,
      dirtyIndicator: null,
    });
    content.appendChild(sourceRow.row);

    const runRow = createAlignedRowEl({
      title: 'Status',
      controls: statusControls,
      dirtyIndicator: trackStaticIndicator(createStateIndicator('layout.running', 'layout', {
        persistenceScope: 'session',
        defaultValue: storageEntryForKey('layout.running')?.default ?? ((layoutBehavior.runState?.() ?? 'stopped') !== 'stopped'),
      })),
    });
    content.appendChild(runRow.row);

    const pauseOnInteractionRow = createAlignedRowEl({
      title: 'Pause on input',
      hint: 'Pauses layout updates during manual pan, rotate, wheel zoom, or pinch. Automatic orbit and camera transitions keep the layout running.',
      controls: pauseOnInteractionToggle,
      dirtyIndicator: trackStaticIndicator(createStateIndicator('layout.pauseOnInteraction', 'layout', {
        defaultValue: storageEntryForKey('layout.pauseOnInteraction')?.default ?? (layoutBehavior.pauseOnInteraction?.() === true),
      })),
    });
    content.appendChild(pauseOnInteractionRow.row);
    content.appendChild(bindingsRoot);

    const panel = this.ui.createPanel({
      id: this.options.id ?? 'helios-ui-layout',
      title: this.options.title ?? 'Layout',
      position: this.options.position ?? { x: 16, y: 360 },
      dock: this.options.dock ?? 'top-right',
      panelSchema: LAYOUT_PANEL_SCHEMA,
      content,
    });

    const syncLayoutChoices = () => {
      const descriptor = getCurrentDescriptor();
      const choices = layoutBehavior.choices?.() ?? [];
      const signature = JSON.stringify([
        descriptor.key,
        ...choices.map((choice) => [choice.value, choice.label]),
      ]);
      if (signature === lastChoiceSignature) {
        if (layoutSelect.value !== descriptor.key) {
          layoutSelect.value = descriptor.key;
        }
        return;
      }
      lastChoiceSignature = signature;
      layoutSelect.textContent = '';
      for (const choice of choices) {
        const option = document.createElement('option');
        option.value = choice.value;
        option.textContent = choice.label;
        layoutSelect.appendChild(option);
      }
      if (!choices.some((choice) => choice.value === descriptor.key)) {
        const option = document.createElement('option');
        option.value = descriptor.key;
        option.textContent = descriptor.label;
        layoutSelect.appendChild(option);
      }
      layoutSelect.value = descriptor.key;
    };

    const syncPositionChoices = () => {
      const descriptor = getCurrentDescriptor();
      const layoutState = layoutBehavior.runState?.() ?? 'stopped';
      const enabled = layoutState !== 'stopped';
      const choices = typeof layoutBehavior.positionAttributeChoices === 'function'
        ? layoutBehavior.positionAttributeChoices()
        : [{ value: CURRENT_POSITION_ATTRIBUTE, label: 'Current positions', dimension: 3 }];
      const signature = JSON.stringify(choices.map((choice) => [choice.value, choice.label, choice.dimension]));
      const fallbackValue = choices[0]?.value ?? CURRENT_POSITION_ATTRIBUTE;
      const shouldUseCurrentPositions = descriptor.dynamic === true && enabled;
      const desiredValue = shouldUseCurrentPositions ? CURRENT_POSITION_ATTRIBUTE : selectedPositionAttribute;
      const nextSelected = choices.some((choice) => choice.value === desiredValue)
        ? desiredValue
        : fallbackValue;

      if (signature !== lastPositionChoiceSignature) {
        lastPositionChoiceSignature = signature;
        positionAttributeSelect.textContent = '';
        for (const choice of choices) {
          const option = document.createElement('option');
          option.value = choice.value;
          option.textContent = choice.label;
          positionAttributeSelect.appendChild(option);
        }
      }

      if (selectedPositionAttribute !== nextSelected) selectedPositionAttribute = nextSelected;
      if (positionAttributeSelect.value !== nextSelected) positionAttributeSelect.value = nextSelected;
    };

    const refreshRunState = () => {
      const descriptor = getCurrentDescriptor();
      const dynamic = descriptor.dynamic === true;
      const state = dynamic ? (layoutBehavior.runState?.() ?? 'stopped') : 'stopped';
      const running = state === 'running';
      const stoppable = state === 'running' || state === 'idle';
      const label = state === 'idle' ? 'idle' : (running ? 'running' : 'stopped');

      setDisplayIfChanged(runRow.row, dynamic ? '' : 'none');
      setDatasetIfChanged(statusControls, 'state', state);
      setDatasetIfChanged(statusVisual, 'state', state);
      setDatasetIfChanged(statusBadge, 'state', state);
      setText(statusText, label);
      setDatasetIfChanged(statusText, 'state', state);
      setDisplayIfChanged(statusSpinner, running ? '' : 'none');
      setDatasetIfChanged(runButton, 'state', state);
      const nextActionLabel = stoppable ? 'Stop layout' : 'Start layout';
      if (runButton.title !== nextActionLabel) runButton.title = nextActionLabel;
      setAttributeIfChanged(runButton, 'aria-label', nextActionLabel);
      const iconKind = stoppable ? 'pause' : 'play';
      if (runButtonIconWrap.dataset.iconKind !== iconKind) {
        runButtonIconWrap.dataset.iconKind = iconKind;
        runButtonIconWrap.replaceChildren(stoppable ? createPauseIcon() : createPlayIcon());
      }
      if (runButtonIconWrap.parentElement !== runButton) runButton.appendChild(runButtonIconWrap);
      setAttributeIfChanged(runButton, 'aria-busy', running ? 'true' : 'false');
    };

    const refreshPauseOnInteraction = () => {
      if (document.activeElement === pauseOnInteractionToggle) return;
      pauseOnInteractionToggle.checked = layoutBehavior.pauseOnInteraction?.() === true;
    };

    const resetStatusHistory = () => {
      statusHistory = [];
      lastStatusSampleAt = Number.NEGATIVE_INFINITY;
      const initialValue = Number(statusBinding?.get?.());
      if (Number.isFinite(initialValue)) {
        statusHistory.push(initialValue);
        lastStatusSampleAt = performance.now();
      }
      const scale = statusBinding?.history?.scale === 'log' ? 'log' : 'linear';
      const bounds = statusBinding?.history ?? null;
      const d = buildSparklinePath(statusHistory, 120, 24, scale, bounds);
      statusSparklinePath.setAttribute('d', d || '');
    };

    const commitBindingValue = (binding, value) => {
      if (!binding) return;
      const parameterPath = binding.key ? `layout.parameters.${binding.key}` : null;
      if (parameterPath && storageEntryForKey(parameterPath) && typeof stateManager?.set === 'function') {
        stateManager.set(parameterPath, value, {
          source: 'ui',
          reason: 'layout-parameter',
          journal: false,
        });
      } else {
        if (binding.key && typeof layoutBehavior.parameter === 'function') {
          layoutBehavior.parameter(binding.key, value, { silent: true });
        } else if (typeof binding.set === 'function') {
          binding.set(value);
        } else {
          return;
        }
        layoutBehavior.emitChange?.('parameter', {
          key: binding.key ?? null,
          value,
          source: 'ui',
        });
        if (binding.key) {
          persistLayoutValue(`layout.parameters.${binding.key}`, value, {
            reason: 'layout-parameter',
            metadata: { parameter: binding.key },
          });
        }
      }
      const descriptor = getCurrentDescriptor();
      const runState = layoutBehavior.runState?.() ?? 'stopped';
      if (descriptor.dynamic === true && runState !== 'stopped') {
        helios.startLayout?.();
      }
      sync(false);
    };

    const refreshStatusBinding = () => {
      setText(statusTempLabel, statusBinding?.label ?? 'Temp.');
      setDisplayIfChanged(statusVisual, statusBinding ? '' : 'none');
      resetStatusHistory();
    };

    const sampleStatusBinding = (now) => {
      if (!statusBinding?.history) return;
      const sampleMs = Math.max(250, Number(statusBinding.history.sampleMs ?? 1000) || 1000);
      if (now - lastStatusSampleAt < sampleMs) return;
      const nextValue = Number(statusBinding.get?.());
      if (!Number.isFinite(nextValue)) return;
      lastStatusSampleAt = now;
      statusHistory.push(nextValue);
      const limit = Math.max(2, Math.floor(statusBinding.history.length ?? 20));
      while (statusHistory.length > limit) statusHistory.shift();
      const scale = statusBinding.history.scale === 'log' ? 'log' : 'linear';
      const bounds = statusBinding.history ?? null;
      const d = buildSparklinePath(statusHistory, 120, 24, scale, bounds);
      statusSparklinePath.setAttribute('d', d || '');
    };

    const addBindingRow = (binding) => {
      let controls = null;
      let rowClass = null;
      let refresh = () => {};
      let sample = null;
      let destroy = () => {};
      let dirtyIndicator = null;
      const parameterPath = binding.key ? `layout.parameters.${binding.key}` : null;
      const createParameterIndicator = () => (parameterPath
        ? createStateIndicator(parameterPath, 'layout.parameters', { defaultValue: binding.get?.() })
        : null);
      if (parameterPath) registerLayoutParameterEntry(binding);

      if (binding.type === 'display') {
        const wrap = document.createElement('div');
        wrap.className = 'helios-ui-layout__display-stack';
        if (binding.history) {
          const sparkline = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          sparkline.setAttribute('viewBox', '0 0 120 28');
          sparkline.setAttribute('preserveAspectRatio', 'none');
          sparkline.classList.add('helios-ui-layout__sparkline');

          const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          path.setAttribute('fill', 'none');
          path.setAttribute('vector-effect', 'non-scaling-stroke');
          sparkline.appendChild(path);

          const history = [];
          const limit = Math.max(2, Math.floor(binding.history.length ?? 20));
          const scale = binding.history.scale === 'log' ? 'log' : 'linear';
          const bounds = binding.history ?? null;

          const renderHistory = () => {
            const d = buildSparklinePath(history, 120, 28, scale, bounds);
            path.setAttribute('d', d || '');
          };

          sample = (now) => {
            const sampleMs = Math.max(250, Number(binding.history.sampleMs ?? 1000) || 1000);
            const lastAt = sample?._lastAt ?? -Infinity;
            if (now - lastAt < sampleMs) return;
            const nextValue = binding.get?.();
            if (!Number.isFinite(Number(nextValue))) return;
            sample._lastAt = now;
            history.push(Number(nextValue));
            while (history.length > limit) history.shift();
            renderHistory();
          };

          const initialValue = Number(binding.get?.());
          if (Number.isFinite(initialValue)) {
            history.push(initialValue);
            sample._lastAt = performance.now();
            renderHistory();
          }

          wrap.appendChild(sparkline);
          controls = wrap;
          refresh = () => {};
        } else {
          const display = document.createElement('div');
          display.className = 'helios-ui-layout__display';
          wrap.appendChild(display);
          controls = wrap;
          refresh = () => {
            setText(display, formatBindingValue(binding, binding.get?.()));
          };
        }
      } else if (binding.type === 'boolean') {
        dirtyIndicator = createParameterIndicator();
        const label = bindingLabel(binding);
        const toggle = createToggleControl({
          checked: Boolean(binding.get?.()),
          onLabel: 'On',
          offLabel: 'Off',
          ariaLabel: label,
        });
        toggle.addEventListener('change', () => {
          commitBindingValue(binding, toggle.checked);
        });
        controls = toggle;
        refresh = () => {
          if (document.activeElement === toggle) return;
          toggle.checked = Boolean(binding.get?.());
        };
      } else if (binding.type === 'select') {
        dirtyIndicator = createParameterIndicator();
        const select = document.createElement('select');
        select.className = 'helios-ui-select';
        select.setAttribute('aria-label', bindingLabel(binding));
        for (const entry of binding.options ?? []) {
          const option = document.createElement('option');
          option.value = String(entry.value);
          option.textContent = entry.label ?? String(entry.value);
          select.appendChild(option);
        }
        select.addEventListener('change', () => {
          commitBindingValue(binding, select.value);
        });
        controls = select;
        refresh = () => {
          if (document.activeElement === select) return;
          const nextValue = String(binding.get?.() ?? '');
          if (select.value !== nextValue) select.value = nextValue;
        };
      } else {
        dirtyIndicator = createParameterIndicator();
        const wrap = document.createElement('div');
        const sliderMin = resolveFiniteBound(binding.sliderMin, binding.min);
        const sliderMax = resolveFiniteBound(binding.sliderMax, binding.max);
        const inputMin = resolveFiniteBound(binding.inputMin, binding.min);
        const inputMax = resolveFiniteBound(binding.inputMax, binding.max);
        const hasRange = Number.isFinite(sliderMin) && Number.isFinite(sliderMax);
        if (hasRange) {
          rowClass = 'helios-ui-row--slider';
          if (usesLogScale(binding)) {
            const logControls = new LogSliderControls({
              value: binding.get?.(),
              minExp: Math.log10(Math.max(1e-12, sliderMin)),
              maxExp: Math.log10(Math.max(1e-12, sliderMax)),
              stepExp: binding.sliderStep ?? 0.01,
              minValue: sliderMin,
              maxValue: sliderMax,
              inputMin,
              inputMax,
              scheduler,
              format: (next) => formatInputNumber(next, binding),
              onCommit: (next) => {
                const clamped = clampNumber(next, inputMin, inputMax);
                if (clamped == null) return;
                commitBindingValue(binding, clamped);
              },
            });
            controls = logControls.element;
            destroy = () => logControls.destroy();
            refresh = () => {
              const next = toFinite(binding.get?.());
              if (next == null) return;
              if (document.activeElement !== logControls.slider && document.activeElement !== logControls.input) {
                logControls.setValue(next);
              }
            };
          } else {
            const linearControls = new SuggestedSliderControls({
              value: binding.get?.(),
              suggested: [sliderMin, sliderMax],
              step: binding.step ?? 0.01,
              inputMin,
              inputMax,
              scheduler,
              onCommit: (next) => {
                const clamped = clampNumber(next, inputMin, inputMax);
                if (clamped == null) return;
                commitBindingValue(binding, clamped);
              },
            });
            linearControls.input.inputMode = 'decimal';
            linearControls.input.step = String(binding.inputStep ?? (binding.step ?? 0.01));
            controls = linearControls.element;
            destroy = () => linearControls.destroy();
            refresh = () => {
              const next = toFinite(binding.get?.());
              if (next == null) return;
              if (document.activeElement !== linearControls.slider && document.activeElement !== linearControls.input) {
                linearControls.set(next);
              }
            };
          }
        } else {
          const input = document.createElement('input');
          input.type = 'number';
          input.inputMode = 'decimal';
          input.className = 'helios-ui-number';
          input.step = String(binding.inputStep ?? (binding.notation === 'scientific' ? 'any' : (binding.step ?? 0.01)));
          input.addEventListener('change', () => {
            const committed = clampNumber(input.value, binding.min, binding.max);
            if (committed == null) return;
            input.value = formatInputNumber(committed, binding);
            commitBindingValue(binding, committed);
          });
          wrap.appendChild(input);
          controls = wrap;
          refresh = () => {
            if (document.activeElement === input) return;
            input.value = formatInputNumber(binding.get?.(), binding);
          };
        }
      }

      const row = createAlignedRowEl({
        title: bindingLabel(binding),
        hint: binding.hint ?? null,
        controls,
        dirtyIndicator,
        rowClass,
      });
      bindingsRoot.appendChild(row.row);
      const previousDestroy = destroy;
      destroy = () => {
        previousDestroy?.();
        dirtyIndicator?.destroy?.();
      };
      controlsByKey.set(binding.key, { refresh, sample, destroy });
      refresh();
      sample?.(performance.now());
    };

    const rebuildBindings = () => {
      const descriptor = getCurrentDescriptor();
      currentDescriptorKey = descriptor.key;
      syncLayoutParameterEntries(descriptor);
      for (const control of controlsByKey.values()) {
        control.destroy?.();
      }
      controlsByKey.clear();
      bindingsRoot.textContent = '';
      statusBinding = null;
      refreshStatusBinding();

      if (!descriptor.bindings?.length) {
        return;
      }

      for (const binding of descriptor.bindings) {
        if (binding?.key === 'alphaCurrent' && binding?.type === 'display' && binding?.history) {
          statusBinding = binding;
          refreshStatusBinding();
          sampleStatusBinding(performance.now());
          continue;
        }
        addBindingRow(binding);
      }
    };

    let suppressRunButtonClick = false;
    const activateRunButton = () => {
      const descriptor = getCurrentDescriptor();
      if (descriptor.dynamic !== true) return;
      const state = layoutBehavior.runState?.() ?? 'stopped';
      if (state === 'running' || state === 'idle') {
        layoutBehavior.stop?.('ui:layout-panel');
      } else {
        layoutBehavior.reheat?.('ui:layout-panel');
        layoutBehavior.start?.();
        selectedPositionAttribute = CURRENT_POSITION_ATTRIBUTE;
      }
      persistLayoutValue('layout.running', !(state === 'running' || state === 'idle'), {
        scope: 'session',
        debounceMs: 0,
        reason: 'layout-running',
      });
      sync(false);
    };

    const refreshBindingValues = () => {
      for (const control of controlsByKey.values()) {
        control.refresh?.();
      }
    };

    const sampleBindingValues = (now) => {
      sampleStatusBinding(now);
      for (const control of controlsByKey.values()) {
        control.sample?.(now);
      }
    };

    const sync = (force = false) => {
      syncLayoutChoices();
      syncPositionChoices();
      const descriptor = getCurrentDescriptor();
      if (force || descriptor.key !== currentDescriptorKey) {
        rebuildBindings();
      }
      refreshBindingValues();
      refreshRunState();
      refreshPauseOnInteraction();
    };

    const applySelectedPositionAttribute = () => {
      // Setting the attribute synchronously refreshes this panel. A running
      // layout displays "Current positions", so retain the user's choice across
      // that refresh rather than accidentally applying the old network buffer.
      const requestedPositionAttribute = selectedPositionAttribute;
      layoutBehavior.positionAttribute?.(requestedPositionAttribute);
      const didSet = layoutBehavior.applyPositionAttribute?.(requestedPositionAttribute);
      if (!didSet) {
        sync(false);
        return;
      }
      const descriptor = getCurrentDescriptor();
      const layoutState = layoutBehavior.runState?.() ?? 'stopped';
      if (descriptor.dynamic === true && layoutState !== 'stopped') {
        selectedPositionAttribute = CURRENT_POSITION_ATTRIBUTE;
      }
      sync(false);
    };

    positionAttributeSelect.addEventListener('change', () => {
      selectedPositionAttribute = positionAttributeSelect.value || CURRENT_POSITION_ATTRIBUTE;
      applySelectedPositionAttribute();
    });

    runButton.addEventListener('pointerup', (event) => {
      if (runButton.disabled) return;
      if (event.button != null && event.button !== 0) return;
      suppressRunButtonClick = true;
      activateRunButton();
    });

    runButton.addEventListener('click', () => {
      if (suppressRunButtonClick) {
        suppressRunButtonClick = false;
        return;
      }
      activateRunButton();
    });

    pauseOnInteractionToggle.addEventListener('change', () => {
      layoutBehavior.pauseOnInteraction?.(pauseOnInteractionToggle.checked);
      persistLayoutValue('layout.pauseOnInteraction', pauseOnInteractionToggle.checked, {
        reason: 'layout-pause-on-input',
      });
      sync(false);
    });

    layoutSelect.addEventListener('change', () => {
      layoutBehavior.type?.(layoutSelect.value);
      persistLayoutValue('layout.layoutType', layoutSelect.value, {
        reason: 'layout-type',
      });
      if (layoutSelect.value === 'static') {
        layoutBehavior.stop?.('ui:layout-panel');
        persistLayoutValue('layout.running', false, {
          scope: 'session',
          debounceMs: 0,
          reason: 'layout-running',
        });
      } else if ((layoutBehavior.runState?.() ?? 'stopped') !== 'stopped') {
        selectedPositionAttribute = CURRENT_POSITION_ATTRIBUTE;
      }
      sync(false);
    });

    const unsubscribers = [
      // Binding updates and run-state changes should refresh values in place.
      // Rebuilding controls during an active drag breaks native range interaction.
      layoutBehavior.on?.('change', (event) => {
        const reason = event?.reason;
        sync(reason === 'restore' || reason === 'type');
      }) ?? (() => {}),
      subscribe(helios, EVENTS.LAYOUT_CHANGED, () => sync(true)),
      subscribe(helios, EVENTS.LAYOUT_START, () => {
        selectedPositionAttribute = CURRENT_POSITION_ATTRIBUTE;
        sync(false);
      }),
      subscribe(helios, EVENTS.LAYOUT_STOP, () => refreshRunState()),
      subscribe(helios, EVENTS.NETWORK_REPLACED, () => sync(true)),
    ];

    const refreshMs = Math.max(150, Number(this.options.refreshMs ?? 400) || 400);
    const scheduleInterval = typeof scheduler?.scheduleInterval === 'function'
      ? (callback, delay) => scheduler.scheduleInterval(callback, delay)
      : (callback, delay) => window.setInterval(callback, delay);
    const clearIntervalHandle = typeof scheduler?.clearScheduledInterval === 'function'
      ? (handle) => scheduler.clearScheduledInterval(handle)
      : (handle) => window.clearInterval(handle);
    const now = () => {
      const schedulerNow = scheduler?.now?.();
      return Number.isFinite(schedulerNow) ? Number(schedulerNow) : performance.now();
    };
    const refreshTimer = scheduleInterval(() => sync(false), refreshMs);
    const sampleTimer = scheduleInterval(() => sampleBindingValues(now()), 1000);

    sync(true);

    const originalDestroy = panel.destroy?.bind(panel);
    if (originalDestroy) {
      panel.destroy = () => {
        clearIntervalHandle(refreshTimer);
        clearIntervalHandle(sampleTimer);
        for (const unsubscribe of unsubscribers) unsubscribe?.();
        for (const control of controlsByKey.values()) {
          control.destroy?.();
        }
        controlsByKey.clear();
        for (const cleanup of parameterEntryCleanups.values()) cleanup?.();
        parameterEntryCleanups.clear();
        for (const cleanup of staticIndicatorCleanups) cleanup?.();
        staticIndicatorCleanups.clear();
        originalDestroy();
      };
    }

    return panel;
  }
}

export default LayoutPanel;
