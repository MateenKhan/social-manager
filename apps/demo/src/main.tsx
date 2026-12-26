import { type ManagerView, SocialManager, type Theme } from '@jugaaadi/social-manager';
import { createFetchClient } from '@jugaaadi/social-manager/client';
import '@jugaaadi/social-manager/styles.css';
import { StrictMode, useCallback, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './demo.css';
import { createDemoClient } from './demo-client';

const VIEWS = /^(plan|posts|accounts|account:[a-z_]+)$/;
const query = new URLSearchParams(location.search);
const startView = VIEWS.test(query.get('view') ?? '') ? (query.get('view') as ManagerView) : 'plan';
const startTheme = (['auto', 'light', 'dark'] as const).find((theme) => theme === query.get('theme')) ?? 'auto';
const startNet = (['fast', 'slow', 'offline'] as const).find((net) => net === query.get('net')) ?? 'fast';
// ?api=/api/social shows the same screens against a server on this site that speaks the plain HTTP form,
// in place of the sample data. Only a path on this site is taken, so a link cannot point the page elsewhere.
const asked = query.get('api') ?? '';
const api = /^\/(?!\/)[\w./-]*$/.test(asked) ? asked : null;
const EVERY_EXTRA = { retime: true, edit: true, drafts: true, files: true, activity: true, retry: true, notices: true };
const NETS = { fast: { delay: 250, offline: false }, slow: { delay: 4000, offline: false }, offline: { delay: 250, offline: true } } as const;

function Demo() {
  const sample = useMemo(() => (api ? null : createDemoClient({ many: Number(query.get('many')) || 0, empty: query.get('start') === 'empty' })), []);
  const client = useMemo(() => sample ?? createFetchClient({ baseUrl: api ?? '', extras: EVERY_EXTRA }), [sample]);
  const [theme, setTheme] = useState<Theme>(startTheme);
  const [net, setNet] = useState<keyof typeof NETS>(startNet);
  const [view, setView] = useState<ManagerView>(startView);
  // For showing what happens when a page cannot be drawn: one of the host's own words throws, once.
  const [broken, setBroken] = useState(false);
  const [told, setTold] = useState('');
  const strings = useMemo(
    () =>
      broken
        ? {
            dayThenTime: (): string => {
              throw new Error('A fault made by the demo, to show a page that cannot be drawn.');
            },
          }
        : undefined,
    [broken],
  );
  const onError = useCallback((error: unknown, context: { where: string; reference: string | null }) => {
    setBroken(false);
    setTold([context.where, context.reference, error instanceof Error ? error.message : ''].filter(Boolean).join(' · '));
  }, []);
  if (sample) Object.assign(sample.net, NETS[net]);
  const dark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <div className="demo">
      {query.has('bare') ? null : (
        <div className="demo-strip" data-theme={dark ? 'dark' : 'light'}>
          <span>
            <b>Demo.</b> {api ? `The screens against the server at ${api} on this site.` : 'A sample business held in this page. Nothing is sent to any network.'}
          </span>
          <label>
            Theme
            <select value={theme} onChange={(event) => setTheme(event.target.value as Theme)}>
              <option value="auto">Device</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          {sample ? (
            <label>
              Connection
              <select value={net} onChange={(event) => setNet(event.target.value as keyof typeof NETS)}>
                <option value="fast">Fast</option>
                <option value="slow">Slow (4 s an answer)</option>
                <option value="offline">Cut</option>
              </select>
            </label>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setView('posts');
              setBroken(true);
            }}
          >
            Break a page
          </button>
          {told ? <span className="demo-told">Told to the host: {told}</span> : null}
        </div>
      )}
      <div className="demo-manager">
        <SocialManager
          client={client}
          theme={theme}
          locale="en-GB"
          view={view}
          onViewChange={setView}
          brand={{ name: 'Example Studio', note: 'Sample business', picture: 'm/mark.svg' }}
          strings={strings}
          onError={onError}
          storageKey="social-manager-demo"
          navigate={sample ? (url) => sample.finishConnect(url) : undefined}
        />
      </div>
    </div>
  );
}

const root = document.getElementById('root');
if (root)
  createRoot(root).render(
    <StrictMode>
      <Demo />
    </StrictMode>,
  );
