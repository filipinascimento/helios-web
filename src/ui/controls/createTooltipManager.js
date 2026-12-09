/**
 * Attach text tooltips to controls. The returned manager owns their event listeners.
 * @public
 * @apiSection Interface
 * @param {object} [options] - Tooltip configuration.
 * @param {boolean} [options.compact=false] - Use a close-fitting, opaque tooltip for short icon names.
 * @param {object} [options.scheduler] - Optional timer scheduler for delayed hiding.
 * @returns {{attachTooltip: (element: HTMLElement, hint: string) => (() => void), destroy: () => void}} Attaching a tooltip returns its cleanup function. Destroy removes all tooltips.
 */
export function createTooltipManager(options = {}) {
  const scheduler = options.scheduler ?? null;
  const compact = options.compact === true;
  const gap = compact ? 4 : 8;
  const cleanups = new Set();

  const attachTooltip = (anchorEl, hint) => {
    if (!anchorEl || !hint) return () => {};

    let tooltip = null;
    let tooltipRoot = null;
    let hideTooltipTimer = null;

    const resolveTooltipRoot = () => anchorEl.closest?.('.helios-ui') ?? anchorEl.ownerDocument?.body ?? document.body;

    const setTooltipHidden = (hidden) => {
      if (!tooltip) return;
      tooltip.dataset.open = hidden ? 'false' : 'true';
      tooltip.hidden = hidden;
    };

    const placeTooltip = () => {
      if (!tooltip) return;
      const anchor = tooltip.dataset.anchorId ? anchorEl.ownerDocument?.getElementById?.(tooltip.dataset.anchorId) : null;
      const el = anchor ?? null;
      if (!el) return;

      const margin = 8;
      const rect = el.getBoundingClientRect();
      const { innerWidth: vw, innerHeight: vh } = window;

      tooltip.style.left = '0px';
      tooltip.style.top = '0px';
      tooltip.style.transform = 'translate(-9999px, -9999px)';
      const tipRect = tooltip.getBoundingClientRect();

      const preferredLeft = rect.left + rect.width / 2 - tipRect.width / 2;
      const left = Math.max(margin, Math.min(vw - margin - tipRect.width, preferredLeft));

      const preferredTop = rect.top - gap - tipRect.height;
      const fallbackTop = rect.bottom + gap;
      const top = preferredTop >= margin ? preferredTop : Math.min(vh - margin - tipRect.height, fallbackTop);

      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
      tooltip.style.transform = 'translate(0, 0)';
    };

    const scheduleHideTooltip = () => {
      if (hideTooltipTimer != null) {
        if (typeof scheduler?.clearScheduledTimeout === 'function') scheduler.clearScheduledTimeout(hideTooltipTimer);
        else window.clearTimeout(hideTooltipTimer);
      }
      const hide = () => {
        hideTooltipTimer = null;
        setTooltipHidden(true);
      };
      hideTooltipTimer = typeof scheduler?.scheduleTimeout === 'function'
        ? scheduler.scheduleTimeout(hide, 120)
        : window.setTimeout(hide, 120);
    };

    const showTooltip = () => {
      if (!tooltip) return;
      if (hideTooltipTimer != null) {
        if (typeof scheduler?.clearScheduledTimeout === 'function') scheduler.clearScheduledTimeout(hideTooltipTimer);
        else window.clearTimeout(hideTooltipTimer);
        hideTooltipTimer = null;
      }
      if (!tooltipRoot) {
        tooltipRoot = resolveTooltipRoot();
        tooltipRoot.appendChild(tooltip);
      }
      setTooltipHidden(false);
      placeTooltip();
    };

    tooltip = document.createElement('div');
    tooltip.className = 'helios-ui-tooltip';
    if (compact) tooltip.classList.add('helios-ui-tooltip--compact');
    tooltip.hidden = true;
    tooltip.dataset.open = 'false';
    tooltip.textContent = hint;
    tooltip.setAttribute('role', 'tooltip');

    const tooltipId = `helios-ui-tooltip-${Math.random().toString(16).slice(2)}`;
    tooltip.dataset.anchorId = tooltipId;
    anchorEl.id = tooltipId;
    anchorEl.tabIndex = 0;

    const onPointerEnter = () => showTooltip();
    const onPointerLeave = () => scheduleHideTooltip();
    const onFocus = () => showTooltip();
    const onBlur = () => setTooltipHidden(true);
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setTooltipHidden(true);
        anchorEl.blur();
      }
    };
    const onScrollOrResize = () => {
      if (!tooltip || tooltip.hidden) return;
      placeTooltip();
    };

    anchorEl.addEventListener('pointerenter', onPointerEnter);
    anchorEl.addEventListener('pointerleave', onPointerLeave);
    anchorEl.addEventListener('focus', onFocus);
    anchorEl.addEventListener('blur', onBlur);
    anchorEl.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScrollOrResize, { capture: true });
    window.addEventListener('resize', onScrollOrResize);

    const cleanup = () => {
      cleanups.delete(cleanup);
      if (hideTooltipTimer != null) {
        if (typeof scheduler?.clearScheduledTimeout === 'function') scheduler.clearScheduledTimeout(hideTooltipTimer);
        else window.clearTimeout(hideTooltipTimer);
      }
      anchorEl.removeEventListener('pointerenter', onPointerEnter);
      anchorEl.removeEventListener('pointerleave', onPointerLeave);
      anchorEl.removeEventListener('focus', onFocus);
      anchorEl.removeEventListener('blur', onBlur);
      anchorEl.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScrollOrResize, { capture: true });
      window.removeEventListener('resize', onScrollOrResize);
      tooltip?.remove?.();
      tooltip = null;
      tooltipRoot = null;
    };

    cleanups.add(cleanup);
    return cleanup;
  };

  return {
    attachTooltip,
    destroy() {
      for (const cleanup of cleanups) cleanup();
      cleanups.clear();
    },
  };
}
