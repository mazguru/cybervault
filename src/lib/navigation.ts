import type { ActiveView } from '../types/backup';

export const VIEW_PATHS: Record<ActiveView, string> = {
  overview: '/dashboard',
  backup: '/backup',
  targets: '/targets',
  storage: '/storage',
  history: '/history',
  schedule: '/schedule',
  drive: '/drive',
  config: '/settings',
};

const VIEWS: ActiveView[] = ['overview', 'backup', 'targets', 'storage', 'history', 'schedule', 'drive', 'config'];

export function getViewFromPath(pathname: string): ActiveView {
  return VIEWS.find((view) => VIEW_PATHS[view] === pathname) || 'overview';
}
