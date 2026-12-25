import type { ReactElement } from 'react';
import type { Audience, Privacy, SocialAccount } from '../client/types';
import type { DraftProblem } from '../logic/draft';
import { rulesFor } from '../logic/networks';
import { type RepeatPreset, REPEAT_PRESETS } from '../logic/schedule';
import type { ComposerState, ComposerStore } from '../state/composer';
import type { Strings } from '../strings';
import { Button, cx, Icon, Switch } from './kit';
import { NetworkLogo } from './NetworkLogo';

const AUDIENCES: readonly Audience[] = ['everyone', 'friends', 'followers', 'only_me'];
const PRIVACIES: readonly Privacy[] = ['public', 'unlisted', 'private'];

interface SettingsProps {
  state: ComposerState;
  composer: ComposerStore;
  strings: Strings;
  /** The chosen accounts, in the order they were chosen. */
  accounts: readonly SocialAccount[];
}

const needs = (problems: readonly DraftProblem[], code: DraftProblem['code'], accountId: string): boolean => problems.some((problem) => problem.code === code && (!('accountId' in problem) || problem.accountId === accountId));

/** The few choices some networks ask for with every post: who may see it, which board it goes on, and so on. */
export function ComposerSettings({ state, composer, strings, accounts }: SettingsProps): ReactElement | null {
  const { draft, problems } = state;
  const rows: ReactElement[] = [];
  for (const account of accounts) {
    const asks = rulesFor(account.network).asks;
    const options = draft.options[account.id] ?? {};
    const logo = <NetworkLogo network={account.network} />;
    const row = (key: string, label: string, control: ReactElement) => (
      <li key={`${account.id}-${key}`}>
        {logo}
        <span>{label}</span>
        {control}
      </li>
    );
    const toggle = (key: 'madeForKids' | 'comments' | 'duet' | 'stitch' | 'promotes' | 'aiMade', label: string, allowed = true) =>
      row(key, label, <Switch checked={allowed && !!options[key]} disabled={!allowed} label={label} onChange={(checked) => composer.setOption(account.id, { [key]: checked })} />);
    if (asks.includes('audience')) {
      const rules = state.rules[account.id];
      const choices = rules?.audiences.length ? rules.audiences : AUDIENCES;
      rows.push(
        row(
          'audience',
          strings.whoCanSee,
          <select
            className={cx('sm-field', needs(problems, 'audience_needed', account.id) && !options.audience && 'is-needed')}
            aria-label={strings.whoCanSee}
            aria-invalid={(needs(problems, 'audience_needed', account.id) && !options.audience) || undefined}
            value={options.audience ?? ''}
            onChange={(event) => composer.setOption(account.id, { audience: (event.target.value || undefined) as Audience | undefined })}
          >
            <option value="">{strings.choose}</option>
            {choices.map((audience) => (
              <option key={audience} value={audience}>
                {strings.audience[audience]}
              </option>
            ))}
          </select>,
        ),
      );
      if (asks.includes('interactions')) {
        rows.push(toggle('comments', strings.allowComments, rules?.comments !== false));
        if (draft.kind === 'video') rows.push(toggle('duet', strings.allowDuet, rules?.duet !== false), toggle('stitch', strings.allowStitch, rules?.stitch !== false));
      }
      if (asks.includes('disclosure')) rows.push(toggle('promotes', strings.promotes), toggle('aiMade', strings.aiMade));
    }
    if (asks.includes('privacy')) {
      rows.push(
        row(
          'privacy',
          strings.whoCanFind,
          <select className="sm-field" aria-label={strings.whoCanFind} value={options.privacy ?? 'public'} onChange={(event) => composer.setOption(account.id, { privacy: event.target.value as Privacy })}>
            {PRIVACIES.map((privacy) => (
              <option key={privacy} value={privacy}>
                {strings.privacy[privacy]}
              </option>
            ))}
          </select>,
        ),
      );
    }
    if (asks.includes('madeForKids')) rows.push(toggle('madeForKids', strings.madeForKids));
    if (asks.includes('board')) {
      const boards = state.boards[account.id];
      const missing = needs(problems, 'board_needed', account.id) && !options.board;
      rows.push(
        row(
          'board',
          strings.board,
          boards?.state === 'failed' ? (
            <Button icon="again" onClick={() => composer.retryBoards(account.id)}>
              {strings.retry}
            </Button>
          ) : (
            <select
              className={cx('sm-field', missing && 'is-needed')}
              aria-label={strings.board}
              aria-invalid={missing || undefined}
              aria-busy={boards?.state === 'loading' || undefined}
              disabled={!boards?.loaded}
              value={options.board ?? ''}
              onChange={(event) => composer.setOption(account.id, { board: event.target.value || undefined })}
            >
              <option value="">{boards?.loaded ? strings.choose : strings.loading}</option>
              {(boards?.data ?? []).map((board) => (
                <option key={board.id} value={board.id}>
                  {board.name}
                </option>
              ))}
            </select>
          ),
        ),
      );
    }
  }
  return rows.length > 0 ? <ul className="sm-set sm-group">{rows}</ul> : null;
}

/** How often the post goes out: once, or again and again on chosen days until it is stopped. */
export function ComposerRepeat({ state, composer, strings, accounts }: SettingsProps): ReactElement {
  const { draft } = state;
  const sentence = composer.repeatSentence();
  const first = composer.firstOutWords();
  const once = accounts.filter((account) => !rulesFor(account.network).repeats);
  return (
    <div className="sm-group">
      <h2>{strings.repeat}</h2>
      <div className="sm-when">
        <div className="sm-presets" role="group" aria-label={strings.repeat}>
          {REPEAT_PRESETS.map((preset: RepeatPreset) => (
            <button key={preset} type="button" aria-pressed={draft.preset === preset} onClick={() => composer.setPreset(preset)}>
              {strings.presets[preset]}
            </button>
          ))}
        </div>
        {draft.preset === 'own' || draft.preset === 'week' ? (
          <div className="sm-days" role="group" aria-label={strings.presets.own}>
            {strings.dayLetters.map((letter, index) => (
              <button key={index} type="button" aria-pressed={draft.days.includes(index + 1)} aria-label={strings.dayNames[index]} onClick={() => composer.toggleDay(index + 1)}>
                {letter}
              </button>
            ))}
          </div>
        ) : null}
        {draft.preset === 'once' ? null : (
          <p aria-live="polite">
            <Icon name="repeat" />
            {sentence ? strings.untilStop('\u0000').split('\u0000')[0] : null}
            <b>{sentence ?? strings.chooseOneDay}</b>
            {sentence ? strings.untilStop('\u0000').split('\u0000')[1] : null}
          </p>
        )}
        {first ? <p className="sm-small">{first}</p> : null}
        {draft.preset !== 'once' && once.length > 0
          ? [...new Set(once.map((account) => rulesFor(account.network).name))].map((name) => (
              <p key={name} className="sm-small">
                {strings.onceOnly(name)}
              </p>
            ))
          : null}
      </div>
    </div>
  );
}
