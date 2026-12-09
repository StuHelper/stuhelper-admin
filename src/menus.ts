import type { Component } from 'vue';

import {
  BadgeCheck,
  BookOpen,
  Coins,
  Database,
  KeyRound,
  LayoutDashboard,
  MessagesSquare,
  ScrollText,
  Settings,
  Shield,
} from 'lucide-vue-next';

import { pageTitles } from './navigation';
import { routeCapabilityAvailable } from './shared/capabilities';

export interface MenuRecord {
  name: string;
  path: string;
  icon?: Component;
  children?: MenuRecord[];
}

function page(path: string): MenuRecord {
  return { name: pageTitles[path]!, path };
}

// The deployment and current administrator permissions both filter navigation.
export const menus: MenuRecord[] = [
  { ...page('/'), icon: LayoutDashboard },
  {
    name: 'navigation.people',
    path: '/menu/people',
    icon: BadgeCheck,
    children: ['/system/lookup', '/verification', '/verification/teachers', '/system/closures'].map(
      (path) => page(path),
    ),
  },
  {
    name: 'navigation.content',
    path: '/menu/content',
    icon: BookOpen,
    children: [
      '/moderation/queue',
      '/moderation/content',
      '/resources/reviews',
      '/resources',
      '/catalog',
      '/catalog/teacher-sites',
      '/catalog/teacher-sites/requests',
      '/moderation/presentation',
      '/moderation/policies',
      '/resources/categories',
      '/resources/directories',
      '/catalog/imports',
      '/catalog/timetable',
    ].map((path) => page(path)),
  },
  {
    name: 'navigation.community',
    path: '/menu/community',
    icon: MessagesSquare,
    children: ['/qq/groups', '/qq-binding', '/moderation/feedback'].map((path) => page(path)),
  },
  {
    name: 'navigation.risk',
    path: '/menu/risk',
    icon: Shield,
    children: ['/system/access-guard', '/moderation/reading-cases'].map((path) => page(path)),
  },
  {
    name: 'page.menu.billingGroup',
    path: '/billing-group',
    icon: Coins,
    children: [
      '/billing/refunds',
      '/billing/accounts',
      '/billing/memberships',
      '/billing/config',
    ].map((path) => page(path)),
  },
  {
    name: 'navigation.openPlatform',
    path: '/menu/open-platform',
    icon: KeyRound,
    children: ['/open-platform', '/open-platform/overdue'].map((path) => page(path)),
  },
  {
    name: 'navigation.storage',
    path: '/storage-group',
    icon: Database,
    children: [
      '/storage',
      '/storage/custody',
      '/storage/contributions',
      '/storage/admissions',
      '/storage/restricted-intake',
    ].map((path) => page(path)),
  },
  {
    name: 'navigation.system',
    path: '/system',
    icon: Settings,
    children: [
      '/system/policies',
      '/system/roles',
      '/system/operations',
      '/system/sessions',
      '/system/eligibility',
      '/system/legal/documents',
      '/system/legal/variables',
      '/system/event-retries',
    ].map((path) => page(path)),
  },
  {
    name: 'navigation.audit',
    path: '/menu/audit',
    icon: ScrollText,
    children: ['/system/audit', '/system/closure-audit'].map((path) => page(path)),
  },
];

/** Empty groups disappear along with their unavailable children. */
export function availableMenus(
  has: (capability: string) => boolean,
  legalAccess: boolean,
  items = menus,
  canShow: (path: string) => boolean = () => true,
): MenuRecord[] {
  return items.flatMap((item) => {
    if (item.path.startsWith('/system/legal/') && !legalAccess) return [];
    if (!routeCapabilityAvailable(item.path, has) || !canShow(item.path)) return [];
    if (!item.children) return [item];
    const children = availableMenus(has, legalAccess, item.children, canShow);
    return children.length > 0 ? [{ ...item, children }] : [];
  });
}
