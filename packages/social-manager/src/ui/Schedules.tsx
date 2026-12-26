import { type ReactElement, useEffect, useRef, useState } from 'react';
import type { Schedule, SocialAccount, SocialPost } from '../client/types';
import { queueOf } from '../logic/board';
import { rulesFor } from '../logic/networks';
import { headlineOf } from '../logic/posts';
import { EVERY_DAY, ruleOfPreset, SCHEDULE_PRESETS, type SchedulePreset } from '../logic/schedule';
import { isClockTime } from '../logic/time';
import { isWaiting } from '../state/resource';
import { useManager, useManagerState } from './context';
import { Button, cx, Icon, Skeleton, Switch, WaitNote } from './kit';
import { NetworkLogo, NetworkLogos } from './NetworkLogo';
import { Pane } from './Pane';

interface CardProps {
  schedule: Schedule;
  queue: SocialPost[];
  accounts: readonly SocialAccount[];
  onEdit: () => void;
}

function ScheduleCard({ schedule, queue, accounts, onEdit }: CardProps): ReactElement {
  const { store, strings, can } = useManager();
  const [asking, setAsking] = useState(false);
  const networks = [...new Set(schedule.accountIds.flatMap((id) => accounts.filter((account) => account.id === id).map((account) => account.network)))];
  const move = (index: number, by: number) => {
    const ids = queue.map((post) => post.id);
    const [moved] = ids.splice(index, 1);
    if (moved === undefined) return;
    ids.splice(index + by, 0, moved);
    void store.orderSchedule(schedule.id, ids);
  };
  return (
    <li className="sm-sched">
      <div className="sm-sched-head">
        <div>
          <h3>{schedule.name}</h3>
          <NetworkLogos networks={networks} />
        </div>
        <Switch checked={!schedule.paused} disabled={!can.editSchedules} label={strings.runSchedule(schedule.name)} onChange={(on) => void store.editSchedule(schedule.id, { paused: !on })} />
        {can.editSchedules ? <Button quiet iconOnly icon="pen" aria-label={strings.editScheduleNamed(schedule.name)} onClick={onEdit} /> : null}
        {can.deleteSchedules ? <Button quiet iconOnly icon="bin" aria-label={strings.deleteSchedule(schedule.name)} aria-expanded={asking} onClick={() => setAsking(!asking)} /> : null}
      </div>
      {asking ? (
        <div className="sm-ask" role="group" aria-label={strings.deleteSchedule(schedule.name)}>
          <h3>{strings.deleteQuestion}</h3>
          <span className="sm-small">{strings.deleteLoses(queue.length)}</span>
          <div className="sm-steps">
            <Button onClick={() => setAsking(false)}>{strings.keepIt}</Button>
            <Button onClick={() => void store.deleteSchedule(schedule.id)}>{strings.deleteYes}</Button>
          </div>
        </div>
      ) : null}
      <div className="sm-days" role="img" aria-label={schedule.days.map((day) => strings.dayNames[day - 1]).join(strings.listJoin)}>
        {strings.dayLetters.map((letter, index) => (
          <span key={index} className={cx(schedule.days.includes(index + 1) && 'is-on')} aria-hidden="true">
            {letter}
          </span>
        ))}
      </div>
      <div className="sm-times sm-num">
        {schedule.times.map((time) => (
          <span key={time}>{time}</span>
        ))}
        {queue.length > 0 ? <em className="sm-small">{strings.waitingIn(queue.length)}</em> : null}
      </div>
      {can.orderSchedules && queue.length > 1 ? (
        <ol className="sm-queue">
          {queue.map((post, index) => {
            const words = headlineOf(post) || strings.textPost;
            return (
              <li key={post.id}>
                <span>{words}</span>
                <Button quiet iconOnly icon="up" disabled={index === 0} aria-label={strings.moveUp(words)} onClick={() => move(index, -1)} />
                <Button quiet iconOnly icon="down" disabled={index === queue.length - 1} aria-label={strings.moveDown(words)} onClick={() => move(index, 1)} />
              </li>
            );
          })}
        </ol>
      ) : null}
      <div className="sm-loop">
        <Icon name="again" />
        <span>{strings.startAgain}</span>
        <Switch checked={schedule.repeat} disabled={!can.editSchedules} label={strings.startAgainFor(schedule.name)} onChange={(repeat) => void store.editSchedule(schedule.id, { repeat })} />
      </div>
    </li>
  );
}

interface Form {
  /** The schedule being changed, or null for a new one. */
  id: string | null;
  preset: SchedulePreset | 'own';
  days: number[];
  times: string[];
  repeat: boolean;
  name: string;
  accountIds: string[] | null;
}

const FRESH: Form = { id: null, preset: 'day', days: [...EVERY_DAY], times: ['09:00'], repeat: false, name: '', accountIds: null };

export interface SchedulesProps {
  onClose: () => void;
}

/**
 * The repeating schedules: days and times chosen once, at which the next
 * waiting post goes out by itself. Each can be paused, changed, set to start
 * again, reordered and deleted, and a new one can be made.
 */
export function Schedules({ onClose }: SchedulesProps): ReactElement {
  const { store, strings, can } = useManager();
  const schedules = useManagerState((state) => state.schedules);
  const posts = useManagerState((state) => state.posts.data);
  const overview = useManagerState((state) => state.overview);
  const [form, setForm] = useState<Form>(FRESH);
  const [saving, setSaving] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const accounts = overview.data.accounts;
  const ready = accounts.filter((account) => account.ready);
  const chosen = form.accountIds ?? ready.slice(0, 1).map((account) => account.id);
  const list = schedules.data.filter((schedule) => !schedule.single);
  const waiting = isWaiting(schedules);
  const editing = form.id !== null && list.some((schedule) => schedule.id === form.id);
  // A new schedule needs an account to post from. Until one is chosen the form can be filled in, and says what is missing.
  const missing = editing || chosen.length > 0 ? null : ready.length === 0 ? strings.connectToPost : strings.chooseAccountFirst;
  const showForm = editing ? can.editSchedules : can.makeSchedules;
  useEffect(() => {
    if (schedules.state === 'idle') store.load('schedules');
  }, [schedules.state, store]);

  const edit = (schedule: Schedule) => {
    setForm({ id: schedule.id, preset: 'own', days: [...schedule.days], times: [...schedule.times], repeat: schedule.repeat, name: schedule.name, accountIds: [...schedule.accountIds] });
    heading.current?.scrollIntoView({ block: 'start' });
    nameField.current?.focus({ preventScroll: true });
  };
  const setPreset = (preset: SchedulePreset) => setForm({ ...form, preset, ...ruleOfPreset(preset, { weekday: 1, time: '09:00' }) });
  const toggleDay = (day: number) => setForm({ ...form, preset: 'own', days: form.days.includes(day) ? form.days.filter((entry) => entry !== day) : [...form.days, day].sort((a, b) => a - b) });
  const setTime = (index: number, time: string) => (isClockTime(time) ? setForm({ ...form, times: form.times.map((entry, at) => (at === index ? time : entry)) }) : undefined);
  const toggleAccount = (id: string) => setForm({ ...form, accountIds: chosen.includes(id) ? chosen.filter((entry) => entry !== id) : [...chosen, id] });
  const save = async () => {
    if (form.days.length === 0) return store.say(strings.chooseDayFirst, { tone: 'bad' });
    if (chosen.length === 0) return store.say(strings.chooseAccountFirst, { tone: 'bad' });
    const fields = { name: form.name.trim() || strings.scheduleNames[form.preset], days: form.days, times: [...new Set(form.times)].sort(), repeat: form.repeat, accountIds: chosen };
    setSaving(true);
    const done = editing && form.id !== null ? await store.editSchedule(form.id, fields) : (await store.createSchedule({ ...fields, timeZone: store.timeZone })) !== null;
    setSaving(false);
    if (!done) return;
    if (editing) store.say(strings.scheduleSaved);
    setForm(FRESH);
  };

  return (
    <Pane label={strings.repeatingSchedules} kind="schedules" onClose={onClose}>
      <header>
        <h2>{strings.repeatingSchedules}</h2>
        <span className="sm-spacer" />
        <Button quiet iconOnly icon="x" aria-label={strings.close} data-sm-autofocus="" onClick={onClose} />
      </header>
      <div className="sm-pane-in">
        <p className="sm-small sm-sched-intro">{strings.schedulesIntro}</p>
        <WaitNote state={schedules.loaded ? 'ready' : schedules.state} strings={strings} onRetry={() => store.load('schedules')} />
        {waiting ? (
          <div aria-busy="true">
            <Skeleton className="sm-sched" />
            <Skeleton className="sm-sched" />
          </div>
        ) : list.length === 0 && schedules.loaded ? (
          <p className="sm-small">{strings.noSchedules}</p>
        ) : (
          <ul aria-label={strings.repeatingSchedules}>
            {list.map((schedule) => (
              <ScheduleCard key={schedule.id} schedule={schedule} queue={queueOf(posts, schedule.id)} accounts={accounts} onEdit={() => edit(schedule)} />
            ))}
          </ul>
        )}
        {showForm ? (
          <div className="sm-group sm-new-schedule">
            <h2 ref={heading}>{editing ? strings.editSchedule : strings.newSchedule}</h2>
            <input ref={nameField} className="sm-field is-wide" type="text" value={form.name} maxLength={80} placeholder={strings.scheduleNameHint} aria-label={strings.scheduleName} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            <div className="sm-sk" role="group" aria-label={strings.scheduleFor}>
              {ready.map((account) => (
                <button key={account.id} type="button" aria-pressed={chosen.includes(account.id)} aria-label={strings.accountOn(account.name, rulesFor(account.network).name)} title={rulesFor(account.network).name} onClick={() => toggleAccount(account.id)}>
                  <NetworkLogo network={account.network} size="m" />
                </button>
              ))}
            </div>
            <div className="sm-presets" role="group" aria-label={strings.repeat}>
              {SCHEDULE_PRESETS.map((preset) => (
                <button key={preset} type="button" aria-pressed={form.preset === preset} onClick={() => setPreset(preset)}>
                  {strings.schedulePresets[preset]}
                </button>
              ))}
            </div>
            <div className="sm-days" role="group" aria-label={strings.presets.own}>
              {strings.dayLetters.map((letter, index) => (
                <button key={index} type="button" aria-pressed={form.days.includes(index + 1)} aria-label={strings.dayNames[index]} onClick={() => toggleDay(index + 1)}>
                  {letter}
                </button>
              ))}
            </div>
            <div className="sm-times sm-num">
              {form.times.map((time, index) => (
                <input key={index} className="sm-field" type="time" value={time} aria-label={strings.timeNumber(index + 1)} onChange={(event) => setTime(index, event.target.value)} />
              ))}
            </div>
            <div className="sm-loop">
              <Icon name="again" />
              <span>{strings.startAgain}</span>
              <Switch checked={form.repeat} label={strings.startAgain} onChange={(repeat) => setForm({ ...form, repeat })} />
            </div>
          </div>
        ) : null}
      </div>
      {showForm ? (
        <footer>
          {editing ? (
            <>
              <Button onClick={() => setForm(FRESH)}>{strings.cancel}</Button>
              <span className="sm-spacer" />
            </>
          ) : (
            <span className="sm-spacer sm-small">{missing ?? strings.showsAtOnce}</span>
          )}
          <Button primary busy={saving} disabled={missing !== null} onClick={() => void save()}>
            {editing ? strings.saveSchedule : strings.addSchedule}
          </Button>
        </footer>
      ) : null}
    </Pane>
  );
}
