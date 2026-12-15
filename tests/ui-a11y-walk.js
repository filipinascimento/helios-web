// The accessibility walk shared by tests/ui-a11y-gallery.spec.js and tests/ui-a11y-views.spec.js
// (docs/ui/spec/16_testing.md, section 7).
//
// The walk tags every focusable or interactive element under a root, checks in the page what needs no name
// (tabindex, ARIA references, tabs, focus inside aria-hidden, a control inside a heading or a button, a group
// that nothing names), and then asks Playwright for each accessible
// name (`locator.ariaSnapshot()`, with `toHaveAccessibleName` when the snapshot shows another role). The names
// are never computed by hand.
//
// A finding is a string `where | element | problem`. A spec compares the findings with its list of known gaps,
// so that it passes today, fails on a new gap, and fails when a listed gap is fixed.
import { expect } from '@playwright/test';

/** The problems, most severe first: the order of a report. */
export const SEVERITY = Object.freeze([
  'no accessible name',
  'focusable with no role',
  'dialog with no name',
  'group with no name',
  'duplicate name in group',
  'positive tabindex',
  'focusable inside aria-hidden',
  'control inside a heading',
  'control inside a button',
  'broken reference',
  'tab outside a tablist',
  'tab controls no panel',
  'clipped at 200%',
  'overlaps at 200%',
  'horizontal scrollbar at 200%',
  'no boundary in forced colours',
  'running animation under reduced motion',
  'transition under reduced motion',
  'not reached by Tab',
]);

/** Roles that a user operates; an element with one of them needs a name. */
export const INTERACTIVE_ROLES = Object.freeze([
  'button', 'checkbox', 'combobox', 'link', 'listbox', 'menuitem', 'menuitemcheckbox', 'menuitemradio',
  'option', 'radio', 'searchbox', 'slider', 'spinbutton', 'switch', 'tab', 'textbox', 'treeitem',
]);

/**
 * Roles of controls that draw a box of their own, and so must keep a visible boundary under forced colours.
 * Items of a composite widget (tab, option, menu item, tree item, link) are drawn by their container.
 */
export const BOXED_ROLES = Object.freeze([
  'button', 'checkbox', 'combobox', 'listbox', 'radio', 'searchbox', 'slider', 'spinbutton', 'switch', 'textbox',
]);

/**
 * Tags the focusable and interactive elements under `root` with `data-a11y-walk` and checks, in the page, what
 * needs no accessible name. Runs in the page (pass it to `page.evaluate`).
 * @param {{ root: string, where: string, interactive: string[], boxed: string[], mode: 'names' | 'forced' | 'motion' }} options
 *   `root`: a selector of the element to walk (the first match); `where`: the label of the findings.
 * @returns {{ count: number, skipped: number, elements: Array<{ id: number, label: string, role: string, group: string, dialog?: boolean }>, findings: string[] }}
 */
export function tagInPage({ root, where, interactive, boxed, mode }) {
  const top = document.querySelector(root);
  const findings = [];
  const elements = [];
  if (!top) return { count: 0, skipped: 0, elements, findings: [`${where} | ${root} | root not found`] };
  for (const old of document.querySelectorAll('[data-a11y-walk]')) old.removeAttribute('data-a11y-walk');
  window.__a11yWalkId = window.__a11yWalkId ?? 0;

  const nativeRole = (element) => {
    const tag = element.localName;
    if (tag === 'button') return 'button';
    if (tag === 'a' && element.hasAttribute('href')) return 'link';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'select') return element.multiple || element.size > 1 ? 'listbox' : 'combobox';
    if (tag === 'dialog') return 'dialog';
    if (tag === 'input') {
      const type = (element.getAttribute('type') ?? 'text').toLowerCase();
      return ({
        checkbox: 'checkbox', radio: 'radio', range: 'slider', number: 'spinbutton', search: 'searchbox',
        button: 'button', submit: 'button', reset: 'button', image: 'button', color: 'button', file: 'button',
      })[type] ?? (element.hasAttribute('list') ? 'combobox' : 'textbox');
    }
    return '';
  };
  const roleOf = (element) => (element.getAttribute('role') ?? '').trim().split(/\s+/)[0] || nativeRole(element);
  const native = (element) => element.matches('button, a[href], input, select, textarea');

  // A short, stable description: the nearest library element, then the element's tag and first class.
  const label = (element) => {
    const own = `${element.localName}${element.classList[0] ? `.${element.classList[0]}` : ''}`;
    let host = element.parentElement;
    while (host && !host.localName.startsWith('helios-')) host = host.parentElement;
    const hostName = host ? host.localName : '';
    const role = element.getAttribute('role');
    const roleText = role && !own.includes(role) ? `[role=${role}]` : '';
    return `${hostName && !own.startsWith(`${hostName}.`) && hostName !== own ? `${hostName} > ` : ''}${own}${roleText}`;
  };
  // The group a control belongs to, for "no two controls in one group share a name".
  const groupOf = (element) => {
    const group = element.parentElement?.closest('[role="group"], [role="radiogroup"], [role="toolbar"], [role="tablist"], [role="menu"], [role="menubar"], [role="listbox"], fieldset, .helios-setting-group, .helios-setting');
    if (!group) return '';
    if (!group.dataset.a11yGroup) group.dataset.a11yGroup = String(++window.__a11yWalkId);
    return group.dataset.a11yGroup;
  };
  const rendered = (element) => element.checkVisibility ? element.checkVisibility({ visibilityProperty: true }) : element.getClientRects().length > 0;

  let count = 0;
  let skipped = 0;
  const candidates = [...top.querySelectorAll('button, a[href], input, select, textarea, [tabindex], [role], dialog')];
  if (top.matches('[role], [tabindex]')) candidates.unshift(top);
  for (const element of candidates) {
    const role = roleOf(element);
    const tabindex = element.getAttribute('tabindex');
    const tabbable = tabindex != null && Number(tabindex) >= 0;
    const dialog = role === 'dialog' || role === 'alertdialog';
    const isCandidate = native(element) || interactive.includes(role) || tabbable || dialog;
    if (!isCandidate) continue;
    if (element.localName === 'input' && element.type === 'hidden') continue;
    if (element.closest('[inert]') || !rendered(element)) { skipped += 1; continue; }
    count += 1;
    const text = label(element);
    if (mode === 'names') {
      if (tabindex != null && Number(tabindex) > 0) findings.push(`${where} | ${text} | positive tabindex`);
      if (element.closest('[aria-hidden="true"]')) {
        if (element.tabIndex >= 0 && !element.disabled) findings.push(`${where} | ${text} | focusable inside aria-hidden`);
        continue;
      }
      // A heading is its text alone, and a button holds no control: a reader gets the names of what stands inside
      // as the text of the heading, or of the button.
      if (!dialog) {
        const holder = element.parentElement?.closest('h1, h2, h3, h4, h5, h6, [role="heading"], button, summary, [role="button"]');
        if (holder) findings.push(`${where} | ${text} | control inside a ${holder.matches('button, summary, [role="button"]') ? 'button' : 'heading'}`);
      }
      if (role === 'tab') {
        if (!element.closest('[role="tablist"]')) findings.push(`${where} | ${text} | tab outside a tablist`);
        const controls = element.getAttribute('aria-controls');
        const panel = controls ? element.getRootNode().getElementById(controls.trim()) : null;
        if (!panel || panel.getAttribute('role') !== 'tabpanel') findings.push(`${where} | ${text} | tab controls no panel`);
      }
      if (!role) {
        findings.push(`${where} | ${text} | focusable with no role`);
        continue;
      }
      element.dataset.a11yWalk = String(++window.__a11yWalkId);
      elements.push({ id: Number(element.dataset.a11yWalk), label: text, role, group: dialog ? '' : groupOf(element), dialog });
    } else if (mode === 'forced') {
      if (!boxed.includes(role) || element.closest('[aria-hidden="true"]')) continue;
      // The native input under a drawn control is invisible on purpose: its control draws the box.
      const style = getComputedStyle(element);
      if (Number(style.opacity) === 0 || element.getBoundingClientRect().width < 2) continue;
      const boxedBy = (node) => {
        const s = getComputedStyle(node);
        const sides = ['Top', 'Right', 'Bottom', 'Left'].filter((side) => s[`border${side}Style`] !== 'none' && s[`border${side}Style`] !== 'hidden' && parseFloat(s[`border${side}Width`]) > 0);
        const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
        return sides.length === 4 || outline;
      };
      // The boundary may be the element's own; that of a part inside it (the track of a switch); that of the box
      // it sits in on one line (a field around its input and its clear button, a segmented control around its
      // options); the outer shape of its picture (below); or the system's, for a native check box, radio or range
      // that keeps its native appearance.
      const box = element.getBoundingClientRect();
      // A control drawn by an SVG picture (the direction globe) has the outer shape of the picture as its
      // boundary: a circle, an ellipse or a rectangle at least half as wide and as high as the control, stroked
      // at least one pixel wide. An SVG keeps its own colours under forced colours, so the colour is compared
      // with the system colours that stand out from the page; it is not assumed.
      const drawnBy = (node) => {
        if (!(node instanceof SVGGeometryElement) || !node.matches('circle, ellipse, rect')) return false;
        const r = node.getBoundingClientRect();
        if (r.width < box.width / 2 || r.height < box.height / 2) return false;
        const s = getComputedStyle(node);
        const matrix = node.getScreenCTM();
        const scale = matrix ? Math.hypot(matrix.a, matrix.b) : 1;
        if (!(parseFloat(s.strokeWidth) * scale >= 1)) return false;
        // A system colour depends on the colour scheme of the element that uses it: the probe stands beside the control.
        const probe = document.createElement('span');
        probe.style.position = 'absolute';
        element.parentElement.append(probe);
        const system = ['CanvasText', 'ButtonText', 'ButtonBorder', 'Highlight', 'LinkText'].map((name) => {
          probe.style.color = name;
          return getComputedStyle(probe).color;
        });
        probe.remove();
        return system.includes(s.stroke);
      };
      if (element.matches('input[type="checkbox"], input[type="radio"], input[type="range"]') && style.appearance !== 'none') continue;
      const inside = [...element.querySelectorAll('*')].filter((node) => {
        const r = node.getBoundingClientRect();
        return r.width >= 8 && r.height >= 8;
      });
      const around = [];
      for (let node = element.parentElement, level = 0; node && level < 3; node = node.parentElement, level += 1) {
        const r = node.getBoundingClientRect();
        const contains = r.left <= box.left + 0.5 && r.right >= box.right - 0.5 && r.top <= box.top + 0.5 && r.bottom >= box.bottom - 0.5;
        if (contains && r.height <= Math.max(box.height * 1.6, box.height + 12)) around.push(node);
      }
      const parts = [element, ...inside, ...around];
      if (!parts.some(boxedBy) && !inside.some(drawnBy)) findings.push(`${where} | ${text} | no boundary in forced colours`);
    }
  }
  if (mode === 'names') {
    // References: every id named by these attributes exists.
    const scope = [top, ...top.querySelectorAll('[aria-controls], [aria-labelledby], [aria-describedby], [aria-activedescendant], [aria-owns]')];
    for (const element of scope) {
      for (const attribute of ['aria-controls', 'aria-labelledby', 'aria-describedby', 'aria-activedescendant', 'aria-owns']) {
        const value = element.getAttribute(attribute);
        if (value == null) continue;
        const ids = value.trim().split(/\s+/).filter(Boolean);
        if (!ids.length) { findings.push(`${where} | ${label(element)} | broken reference: empty ${attribute}`); continue; }
        for (const id of ids) {
          if (!element.getRootNode().getElementById(id)) findings.push(`${where} | ${label(element)} | broken reference: ${attribute}`);
        }
      }
    }
    // A group has a name: the text that heads it (aria-labelledby, or the legend of a fieldset), or a label of its
    // own. Rows that nothing names are no group.
    const textOf = (element) => (element.getAttribute('aria-label') ?? '').trim() || element.textContent.trim();
    const groups = [...top.querySelectorAll('[role="group"], fieldset')];
    if (top.matches('[role="group"], fieldset')) groups.unshift(top);
    for (const element of groups) {
      const role = element.getAttribute('role');
      if (role != null && role.trim().split(/\s+/)[0] !== 'group') continue;
      if (element.closest('[inert], [aria-hidden="true"]')) continue;
      if (!rendered(element) && getComputedStyle(element).display !== 'contents') continue;
      const labelledby = (element.getAttribute('aria-labelledby') ?? '').trim().split(/\s+/).filter(Boolean);
      const named = labelledby.some((id) => { const target = element.getRootNode().getElementById(id); return target && textOf(target); })
        || (element.getAttribute('aria-label') ?? '').trim()
        || (element.localName === 'fieldset' && [...element.children].some((child) => child.localName === 'legend' && textOf(child)))
        || (element.getAttribute('title') ?? '').trim();
      if (!named) findings.push(`${where} | ${label(element)} | group with no name`);
    }
    // Positive tabindex anywhere under the root, rendered or not.
    for (const element of top.querySelectorAll('[tabindex]')) {
      if (Number(element.getAttribute('tabindex')) > 0 && !element.dataset.a11yWalk) findings.push(`${where} | ${label(element)} | positive tabindex`);
    }
  }
  if (mode === 'motion') {
    // Reduced motion: no running animation, no transition longer than 0.01 s, under the root.
    const seconds = (value) => value.split(',').map((part) => part.trim()).map((part) => (part.endsWith('ms') ? parseFloat(part) / 1000 : parseFloat(part)));
    for (const element of [top, ...top.querySelectorAll('*')]) {
      if (!rendered(element)) continue;
      const style = getComputedStyle(element);
      const durations = seconds(style.transitionDuration);
      const properties = style.transitionProperty.split(',').map((part) => part.trim());
      if (properties.some((property, index) => property !== 'none' && (durations[index % durations.length] ?? 0) > 0.01)) {
        findings.push(`${where} | ${label(element)} | transition under reduced motion`);
      }
    }
    for (const animation of document.getAnimations()) {
      const target = animation.effect?.target;
      if (animation.playState === 'running' && target && top.contains(target)) findings.push(`${where} | ${label(target)} | running animation under reduced motion`);
    }
  }
  return { count, skipped, elements, findings: [...new Set(findings)] };
}

// The role and the name on the first line of an element's aria snapshot, or null.
function parseSnapshotLine(snapshot) {
  let line = (snapshot.split('\n')[0] ?? '').replace(/^- /, '');
  if (line.startsWith("'")) {
    // A YAML single-quoted key: '' stands for '.
    let end = 1;
    while (end < line.length) {
      if (line[end] === "'" && line[end + 1] === "'") end += 2;
      else if (line[end] === "'") break;
      else end += 1;
    }
    line = line.slice(1, end).replace(/''/g, "'");
  }
  const match = /^([a-z]+)(?: ("(?:[^"\\]|\\.)*"))?/.exec(line);
  if (!match) return null;
  return { role: match[1], name: match[2] ? JSON.parse(match[2]) : '' };
}

/**
 * Walks the elements under `root`: the in-page checks, then the accessible names through Playwright, and the
 * names that repeat within one group.
 * @param {import('@playwright/test').Page} page
 * @param {{ root: string, where: string, mode?: 'names' | 'forced' | 'motion' }} options
 * @returns {Promise<{ count: number, skipped: number, findings: string[] }>}
 */
export async function walk(page, { root, where, mode = 'names' }) {
  const result = await page.evaluate(tagInPage, { root, where, interactive: INTERACTIVE_ROLES, boxed: BOXED_ROLES, mode });
  const findings = [...result.findings];
  if (mode !== 'names') return { count: result.count, skipped: result.skipped, findings };
  const byGroup = new Map();
  for (const element of result.elements) {
    const locator = page.locator(`[data-a11y-walk="${element.id}"]`);
    const parsed = parseSnapshotLine(await locator.ariaSnapshot({ timeout: 2000 }).catch(() => ''));
    let name = parsed && parsed.role === element.role ? parsed.name.trim() : null;
    if (name === null) {
      // The snapshot shows another role (a native role the element overrides): ask for the name alone.
      const named = await expect(locator).toHaveAccessibleName(/\S/, { timeout: 1 }).then(() => true, () => false);
      name = named ? undefined : '';
    }
    if (name === '') findings.push(`${where} | ${element.label} | ${element.dialog ? 'dialog with no name' : 'no accessible name'}`);
    if (name && element.group) {
      const key = `${element.group}\u0000${name}`;
      if (byGroup.has(key)) findings.push(`${where} | ${element.label} | duplicate name in group: "${name}"`);
      else byGroup.set(key, element);
    }
  }
  return { count: result.count, skipped: result.skipped, findings: [...new Set(findings)] };
}

/**
 * Compares findings with the list of known gaps, in an order that reads as a report.
 * @param {string[]} found
 * @param {readonly string[]} known
 * @returns {{ added: string[], fixed: string[] }}
 */
export function compareGaps(found, known) {
  const seen = new Set(found);
  const listed = new Set(known);
  return {
    added: sortFindings([...seen].filter((item) => !listed.has(item))),
    fixed: sortFindings([...listed].filter((item) => !seen.has(item))),
  };
}

/**
 * Sorts findings by severity, then by text.
 * @param {string[]} findings
 * @returns {string[]}
 */
export function sortFindings(findings) {
  const rank = (item) => {
    const problem = item.split(' | ')[2] ?? '';
    const index = SEVERITY.findIndex((name) => problem.startsWith(name));
    return index < 0 ? SEVERITY.length : index;
  };
  return [...findings].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}
