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
  about: '/about',
  appLogs: '/application-logs',
  profile: '/profile',
  users: '/users',
  serverUsers: '/server-users',
};

const VIEWS: ActiveView[] = [
  'overview',
  'backup',
  'targets',
  'storage',
  'history',
  'schedule',
  'drive',
  'config',
  'about',
  'appLogs',
  'profile',
  'users',
  'serverUsers',
];

export function getViewFromPath(pathname: string): ActiveView {
  return VIEWS.find((view) => VIEW_PATHS[view] === pathname) || 'overview';
}
