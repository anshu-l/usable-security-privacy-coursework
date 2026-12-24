/**
 * Lab page (researcher tools). Deliberately not linked from the public page.
 * Tabs: Diagnostics (M1) · Evaluate and Make variants (M5) · Study manager (M6).
 * SPEC C9: the only URL parameter read is ?tab=, from an allowlist.
 */
import '../../styles/base.css';
import '../../styles/lab.css';
import { DetectorClient } from '../../engine/detectorClient';
import { el } from '../../shared/el';
import { STRINGS } from '../../shared/strings.en';
import { getMountPoint, renderHeader } from '../common/shell';
import { renderDiagnostics } from './diagnostics';
import { renderTabs, tabFromUrl } from './tabs';

const TAB_IDS = ['diagnostics', 'evaluate', 'variants', 'study'] as const;
type TabId = (typeof TAB_IDS)[number];

const client = new DetectorClient();
const beingBuilt = (): HTMLElement => el('div', {}, [el('p', { class: 'muted' }, [STRINGS.app.beingBuilt])]);

const tabs = TAB_IDS.map((id) => ({
  id,
  label: STRINGS.lab.tabs[id],
  panel: id === 'diagnostics' ? renderDiagnostics(client) : beingBuilt(),
}));

const initial = tabFromUrl<TabId>(window.location.search, TAB_IDS, 'diagnostics');
const tabList = renderTabs(tabs, initial, (id) => {
  const url = new URL(window.location.href);
  url.search = id === 'diagnostics' ? '' : `?tab=${id}`;
  window.history.replaceState(null, '', url);
});

getMountPoint().replaceChildren(
  renderHeader({}),
  el('main', { id: 'main', class: 'page-main page-wide' }, [
    el('p', { class: 'lab-notice', role: 'note' }, [STRINGS.lab.notice]),
    el('h1', {}, [STRINGS.lab.title]),
    tabList,
    ...tabs.map((tab) => tab.panel),
  ]),
);
