import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadManifest } from './remotes';

const root = createRoot(document.getElementById('root')!);
loadManifest()
  .then(() => root.render(<App />))
  .catch((e: unknown) =>
    root.render(
      <p
        role="alert"
        style={{ fontFamily: 'sans-serif', padding: 24 }}
      >{`Couldn't load the app: ${String(e)}`}</p>,
    ),
  );
