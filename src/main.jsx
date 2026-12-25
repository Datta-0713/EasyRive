import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Landing from './pages/Landing.jsx';
import Editor from './editor/Editor.jsx';
import EditorV2 from './editor/v2/EditorV2.jsx';
import './styles/global.css';

function App() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    document.body.dataset.route = path.startsWith('/editor') ? 'editor' : 'site';
  }, [path]);
  if (path.startsWith('/editor')) {
    // v2 editor is the default; the legacy editor stays reachable with ?legacy=1
    const legacy = new URLSearchParams(window.location.search).get('legacy') === '1';
    return legacy ? <Editor /> : <EditorV2 />;
  }
  return <Landing />;
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
