/**
 * Check page rendering (SPEC §8.1, §11). Pure DOM builders: every piece of text, including
 * reasons and metadata values, goes through el() as text.
 */
import type { ModelEntry } from '../../engine/config';
import type { CheckResult } from '../../engine/result';
import { el, type Child } from '../../shared/el';
import { fill } from '../../shared/format';
import { STRINGS } from '../../shared/strings.en';
import type { Verdict } from '../../shared/types';

const C = STRINGS.check;
const D = STRINGS.check.details;

/** Decorative icon per verdict (always shown with the headline text, never alone). */
const ICONS: Readonly<Record<Verdict, string>> = {
  SIGNS: '!',
  CANT_TELL: '?',
  NO_SIGNS: 'i',
  ERROR: '×',
};

const VERDICT_CLASS: Readonly<Record<Verdict, string>> = {
  SIGNS: 'verdict-signs',
  CANT_TELL: 'verdict-cant',
  NO_SIGNS: 'verdict-nosigns',
  ERROR: 'verdict-error',
};

const score = (n: number): string => n.toFixed(2);

function list(items: readonly string[]): HTMLUListElement {
  return el('ul', {}, items.map((item) => el('li', {}, [item])));
}

function detailsSection(heading: string, children: readonly Child[]): HTMLElement {
  return el('section', { class: 'details-section' }, [el('h4', {}, [heading]), ...children]);
}

export function renderDetails(result: CheckResult): HTMLDetailsElement {
  const t = result.thresholdsUsed;
  const sections: HTMLElement[] = [];

  if (result.models.length > 0) {
    sections.push(
      detailsSection(D.scoresHeading, [
        el(
          'ul',
          {},
          result.models.map((m) =>
            el('li', {}, [
              fill(D.modelScore, { name: m.name, score: score(m.score) }),
              m.viewScores.length === 2
                ? el('span', { class: 'muted' }, [
                    ' (',
                    fill(D.viewScores, { first: score(m.viewScores[0] ?? 0), second: score(m.viewScores[1] ?? 0) }),
                    ')',
                  ])
                : null,
            ]),
          ),
        ),
        result.mean === null ? null : el('p', {}, [fill(D.averageScore, { mean: score(result.mean) })]),
        el('p', { class: 'muted' }, [C.scoreNote]),
      ]),
    );
  }

  sections.push(
    detailsSection(D.decisionHeading, [
      el('p', {}, [
        fill(D.decisionRule, {
          high: score(t.ai),
          low: score(t.real),
          modelSpread: score(t.maxModelSpread),
          viewSpread: score(t.maxViewSpread),
        }),
      ]),
      el('p', { class: 'muted' }, [fill(D.settingsVersion, { version: result.thresholdsVersion })]),
    ]),
  );

  const qualityLines = result.quality.flags.map((f) => f.reason);
  sections.push(
    detailsSection(D.qualityHeading, [
      qualityLines.length > 0 ? list(qualityLines) : el('p', {}, [D.qualityNormal]),
      result.quality.jpegQuality === null ? null : el('p', {}, [fill(D.jpegQuality, { quality: result.quality.jpegQuality })]),
    ]),
  );

  if (result.metadataFindings.length > 0) {
    sections.push(
      detailsSection(D.metadataHeading, [
        el(
          'ul',
          {},
          result.metadataFindings.map((f) =>
            el('li', {}, [
              f.sentence,
              f.rawValue === null
                ? null
                : el('span', { class: 'raw-value' }, [
                    ' ',
                    el('code', {}, [fill(D.metadataFound, { source: STRINGS.metadata.sources[f.source], value: f.rawValue })]),
                  ]),
            ]),
          ),
        ),
      ]),
    );
  }

  sections.push(
    detailsSection(D.timingHeading, [el('p', {}, [fill(D.timing, { seconds: (result.durationMs / 1000).toFixed(1) })])]),
  );

  return el('details', { class: 'result-details' }, [el('summary', {}, [C.seeDetails]), ...sections]);
}

export interface ResultCardParts {
  readonly card: HTMLElement;
  readonly heading: HTMLHeadingElement;
  readonly checkAnother: HTMLButtonElement;
  readonly copy: HTMLButtonElement | null;
  readonly copyStatus: HTMLElement;
}

/** The result card. `thumbnailUrl` must be a blob: URL created by this page, or null. */
export function renderResultCard(
  result: CheckResult,
  options: { thumbnailUrl: string | null; footer: string },
): ResultCardParts {
  const heading = el('h2', { id: 'result-heading', class: 'verdict-headline', tabindex: -1 }, [result.headline]);
  const checkAnother = el('button', { type: 'button', class: 'button button-secondary' }, [C.checkAnother]);
  const copy = result.verdict === 'ERROR' ? null : el('button', { type: 'button', class: 'button button-secondary' }, [C.copySummary]);
  const copyStatus = el('p', { class: 'copy-status', role: 'status', 'aria-live': 'polite' });

  const card = el('article', { class: `result-card ${VERDICT_CLASS[result.verdict]}`, 'aria-labelledby': 'result-heading' }, [
    options.thumbnailUrl === null
      ? null
      : el('img', { class: 'result-thumb', src: options.thumbnailUrl, alt: C.thumbnailAlt, decoding: 'async' }),
    el('div', { class: 'verdict-line' }, [
      el('span', { class: 'verdict-icon', 'aria-hidden': 'true' }, [ICONS[result.verdict]]),
      heading,
    ]),
    el('p', { class: 'verdict-subtext' }, [result.subtext]),
    result.reasons.length > 0 ? el('h3', {}, [C.whyHeading]) : null,
    result.reasons.length > 0 ? list(result.reasons) : null,
    result.verdict === 'ERROR' ? null : el('h3', {}, [C.nextStepsHeading]),
    result.verdict === 'ERROR' ? null : list(result.nextSteps),
    result.verdict === 'ERROR' ? null : renderDetails(result),
    el('p', { class: 'result-footer' }, [options.footer]),
    el('div', { class: 'result-actions' }, [checkAnother, copy]),
    copyStatus,
  ]);
  return { card, heading, checkAnother, copy, copyStatus };
}

export function renderIntro(onDismiss: () => void): HTMLElement {
  const dismiss = el('button', { type: 'button', class: 'button button-secondary' }, [STRINGS.intro.dismiss]);
  const intro = el('section', { class: 'intro', 'aria-labelledby': 'intro-heading' }, [
    el('h2', { id: 'intro-heading' }, [STRINGS.intro.heading]),
    list(STRINGS.intro.lines),
    dismiss,
  ]);
  dismiss.addEventListener('click', () => {
    intro.remove();
    onDismiss();
  });
  return intro;
}

export function renderHowItWorks(models: readonly ModelEntry[]): HTMLElement {
  const H = STRINGS.howItWorks;
  return el('section', { id: 'how-this-works', class: 'how', 'aria-labelledby': 'how-heading', tabindex: -1 }, [
    el('h2', { id: 'how-heading' }, [H.heading]),
    el('p', {}, [H.intro]),
    el(
      'ol',
      { class: 'layers' },
      H.layers.map((layer) => el('li', {}, [el('strong', { class: 'layer-title' }, [layer.title]), layer.text])),
    ),
    el('h3', {}, [H.limitsHeading]),
    list(H.limits),
    el('h3', {}, [H.privacyHeading]),
    list(H.privacy),
    el('h3', {}, [H.modelsHeading]),
    models.length === 0
      ? el('p', {}, [H.noModels])
      : list(models.map((m) => fill(H.modelLine, { name: m.displayName, repo: m.source.repo, license: m.source.license }))),
  ]);
}
