import { AdminPage } from './pages/AdminPage';
import { DuckRacePage } from './pages/DuckRacePage';

export function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/admin') {
    return <AdminPage />;
  }
  return <DuckRacePage />;
}
