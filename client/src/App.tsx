import { useEffect, useState } from 'react';
import { HomePage } from './pages/HomePage';
import { LibraryPage } from './pages/LibraryPage';
import { RoomPage } from './pages/RoomPage';

export function navigate(path: string): void {
  if (window.location.pathname === path) return;
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function App() {
  const [path, setPath] = useState(window.location.pathname);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  if (path === '/library') {
    return <LibraryPage />;
  }

  const roomMatch = path.match(/^\/room\/([A-Za-z0-9]{4,8})$/);
  if (roomMatch) {
    return <RoomPage code={roomMatch[1].toUpperCase()} />;
  }

  return <HomePage />;
}
