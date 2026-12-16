import { canUseLog } from '../controls/numeric.js';
import { HeliosIconButton } from '../controls/HeliosIconButton.js';
import { HeliosHistogram } from './HeliosHistogram.js';

// The menu changes the distribution and the axis together. It never writes
// filter bounds, a mapping transform, or a selection into the network.
export function rangeHistogram(owner, options, reread) {
  const chart = owner.el(HeliosHistogram, { compact: true, 'aria-hidden': 'true' });
  const button = owner.el(HeliosIconButton, {
    class: 'helios-histogram-options', icon: 'mapping', hidden: true,
    label: owner.t('chart.histogram.options'), 'aria-haspopup': 'menu',
  });
  let menu = null;
  let positive = false;
  button.addEventListener('click', (event) => event.stopPropagation());
  button.addEventListener('helios-press', () => {
    if (menu) {
      menu.close('trigger');
      return;
    }
    const choice = (key, value, label) => ({
      type: 'radio', label, group: key, checked: options[key] === value,
      run: () => {
        if (options[key] === value) return;
        options[key] = value;
        reread();
      },
    });
    const items = [
      { type: 'heading', label: owner.t('chart.histogram.bins') },
      choice('count', 0, owner.t('chart.histogram.auto')),
      ...[8, 16, 32, 64].map((count) => choice('count', count, String(count))),
      { type: 'separator' },
      { type: 'heading', label: owner.t('chart.histogram.axis') },
      ...['linear', 'sqrt', 'square', ...(positive ? ['log'] : []), 'symlog'].map((scale) => choice('scale', scale, owner.t(`chart.histogram.${scale}`))),
    ];
    menu = button.context('menus').open(button, items, { label: button.label, placement: 'bottom-end' });
    menu.addEventListener('helios-close', () => { menu = null; }, { once: true });
  });
  function show(interval, summary) {
    const visible = summary?.count > 0;
    positive = visible && canUseLog(summary) && canUseLog(interval.trackRange);
    if (visible && options.scale === 'log' && !positive) {
      // A new source or a wider domain can introduce zero. Recount any
      // positive sample that was still binned logarithmically.
      options.scale = 'linear';
      if (canUseLog(summary)) {
        reread();
        return;
      }
    }
    button.hidden = !visible;
    if (chart.summary !== summary) {
      chart.summary = summary;
      interval.requestUpdate('histogram');
    }
    chart.scale = options.scale;
    interval.scale = visible ? options.scale : 'linear';
    interval.histogram = visible ? chart : null;
  }
  return { button, show };
}
