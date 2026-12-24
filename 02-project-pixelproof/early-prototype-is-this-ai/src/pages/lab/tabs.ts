/**
 * Accessible tabs for the lab page (WAI-ARIA tabs pattern: arrow keys, Home/End).
 * The selected tab may come from ?tab=…, which is accepted only from an allowlist (SPEC C9).
 */
import { el, setSafeAttr } from '../../shared/el';

export interface TabDefinition<Id extends string> {
  readonly id: Id;
  readonly label: string;
  readonly panel: HTMLElement;
}

/** Reads ?tab=… and returns it only if it is one of `allowed`. Every other parameter is ignored. */
export function tabFromUrl<Id extends string>(search: string, allowed: readonly Id[], fallback: Id): Id {
  const value = new URLSearchParams(search).get('tab');
  return allowed.find((id) => id === value) ?? fallback;
}

export function renderTabs<Id extends string>(
  tabs: readonly TabDefinition<Id>[],
  initial: Id,
  onChange: (id: Id) => void,
): HTMLElement {
  const buttons = tabs.map((tab) =>
    el(
      'button',
      { type: 'button', role: 'tab', id: `tab-${tab.id}`, 'aria-controls': `panel-${tab.id}`, class: 'tab' },
      [tab.label],
    ),
  );

  function select(index: number, focus: boolean): void {
    tabs.forEach((tab, i) => {
      const selected = i === index;
      const button = buttons[i];
      if (!button) return;
      setSafeAttr(button, 'aria-selected', selected ? 'true' : 'false');
      setSafeAttr(button, 'tabindex', selected ? 0 : -1);
      tab.panel.hidden = !selected;
    });
    const tab = tabs[index];
    if (tab) {
      if (focus) buttons[index]?.focus();
      onChange(tab.id);
    }
  }

  buttons.forEach((button, index) => {
    button.addEventListener('click', () => {
      select(index, false);
    });
    button.addEventListener('keydown', (event) => {
      const last = tabs.length - 1;
      const next =
        event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
        : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
        : event.key === 'Home' ? 0
        : event.key === 'End' ? last
        : null;
      if (next !== null) {
        event.preventDefault();
        select(next, true);
      }
    });
  });

  for (const tab of tabs) {
    setSafeAttr(tab.panel, 'role', 'tabpanel');
    setSafeAttr(tab.panel, 'id', `panel-${tab.id}`);
    setSafeAttr(tab.panel, 'aria-labelledby', `tab-${tab.id}`);
    setSafeAttr(tab.panel, 'tabindex', 0);
  }
  select(Math.max(0, tabs.findIndex((tab) => tab.id === initial)), false);
  return el('div', { class: 'tablist', role: 'tablist', 'aria-label': 'Researcher tools' }, buttons);
}
