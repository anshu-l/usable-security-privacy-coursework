/**
 * Check page (public) entry point.
 * SPEC C9: this page ignores all URL parameters (ESLint forbids reading them in this folder).
 */
import '../../styles/base.css';
import '../../styles/check.css';
import { DetectorClient } from '../../engine/detectorClient';
import { getMountPoint, renderHeader } from '../common/shell';
import { mountCheckPage } from './checkPage';

const root = getMountPoint();
root.replaceChildren(renderHeader({ howLinkHref: '#how-this-works' }));
mountCheckPage(root, { client: new DetectorClient() });
