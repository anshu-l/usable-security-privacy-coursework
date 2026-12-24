/**
 * Study page (participant flow). M0: page shell only; the flow arrives in M6.
 */
import '../../styles/base.css';
import { el } from '../../shared/el';
import { STRINGS } from '../../shared/strings.en';
import { getMountPoint, renderHeader } from '../common/shell';

const root = getMountPoint();
root.replaceChildren(
  renderHeader({}),
  el('main', { id: 'main', class: 'page-main' }, [
    el('h1', {}, [STRINGS.study.title]),
    el('p', { class: 'muted' }, [STRINGS.app.beingBuilt]),
  ]),
);
