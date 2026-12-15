import { AdminPage } from './pages/AdminPage';
import { RoulettePage } from './pages/RoulettePage';

export function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/admin') {
    return <AdminPage />;
  }
  return <RoulettePage />;
}
