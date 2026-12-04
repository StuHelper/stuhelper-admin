import type { MenuRecordRaw } from '@vben/types';

import { BadgeCheck, BookOpen, Coins, Database, Files, KeyRound, LayoutDashboard, Link2, MessageSquare, MessagesSquare, ShieldUser } from 'lucide-vue-next';

import { routeCapability } from './shared/capabilities';

// Sidebar grouped by business area. Menus only guide navigation; the server
// decides on every request whether the administrator may see the data.
export const menus: MenuRecordRaw[] = [
  { name: 'page.menu.overview', path: '/', icon: LayoutDashboard },
  {
    name: 'page.menu.moderation',
    path: '/moderation',
    icon: MessageSquare,
    children: [
      { name: 'page.menu.moderationQueue', path: '/moderation/queue' },
      { name: 'page.readingCases.title', path: '/moderation/reading-cases' },
      { name: 'page.feedback.title', path: '/moderation/feedback' },
      { name: 'page.menu.moderationContent', path: '/moderation/content' },
      { name: 'page.menu.moderationPolicies', path: '/moderation/policies' },
      { name: 'page.menu.moderationPresentation', path: '/moderation/presentation' },
    ],
  },
  {
    name: 'page.menu.catalogGroup',
    path: '/catalog-group',
    icon: BookOpen,
    children: [
      { name: 'page.menu.catalog', path: '/catalog' },
      { name: 'page.menu.catalogImports', path: '/catalog/imports' },
      { name: 'page.menu.catalogTeacherSites', path: '/catalog/teacher-sites' },
      { name: 'page.teacherHomepage.nav.matching', path: '/catalog/teacher-sites/matching' },
      { name: 'page.teacherHomepage.nav.settings', path: '/catalog/teacher-sites/settings' },
      { name: 'page.teacherHomepage.nav.profile', path: '/catalog/teacher-sites/profile' },
      { name: 'page.teacherHomepage.nav.requests', path: '/catalog/teacher-sites/requests' },
      { name: 'page.menu.catalogTimetable', path: '/catalog/timetable' },
    ],
  },
  {
    name: 'page.menu.resourcesGroup',
    path: '/resources-group',
    icon: Files,
    children: [
      { name: 'page.menu.resources', path: '/resources' },
      { name: 'page.menu.resourceReviews', path: '/resources/reviews' },
      { name: 'page.menu.resourceCategories', path: '/resources/categories' },
      { name: 'page.menu.resourceDirectories', path: '/resources/directories' },
    ],
  },
  {
    name: 'page.menu.verificationGroup',
    path: '/verification-group',
    icon: BadgeCheck,
    children: [
      { name: 'page.menu.verification', path: '/verification' },
      { name: 'page.menu.teacherVerification', path: '/verification/teachers' },
    ],
  },
  {
    name: 'page.menu.billingGroup',
    path: '/billing-group',
    icon: Coins,
    children: [
      { name: 'page.menu.billingRefunds', path: '/billing/refunds' },
      { name: 'page.menu.billingAccounts', path: '/billing/accounts' },
      { name: 'page.menu.billingMemberships', path: '/billing/memberships' },
      { name: 'page.menu.billingConfig', path: '/billing/config' },
    ],
  },
  { name: 'page.menu.qqGroups', path: '/qq/groups', icon: MessagesSquare },
  { name: 'page.menu.qqBinding', path: '/qq-binding', icon: Link2 },
  { name: 'page.menu.openPlatform', path: '/open-platform', icon: KeyRound },
  {
    name: 'page.menu.storageGroup',
    path: '/storage-group',
    icon: Database,
    children: [
      { name: 'page.menu.storage', path: '/storage' },
      { name: 'page.menu.custody', path: '/storage/custody' },
      { name: 'page.menu.contributions', path: '/storage/contributions' },
      { name: 'page.admissions.title', path: '/storage/admissions' },
    ],
  },
  {
    name: 'page.menu.accessGroup',
    path: '/system',
    icon: ShieldUser,
    children: [
      { name: 'siteDocuments.title', path: '/system/legal/documents' },
      { name: 'page.menu.legalVariables', path: '/system/legal/variables' },
      { name: 'page.sessionPolicy.title', path: '/system/sessions' },
      { name: 'page.accessGuard.title', path: '/system/access-guard' },
      { name: 'page.eventRetries.title', path: '/system/event-retries' },
      { name: 'page.menu.closures', path: '/system/closures' },
      { name: 'page.closureAudit.title', path: '/system/closure-audit' },
      { name: 'page.menu.accessRoles', path: '/system/roles' },
      { name: 'page.menu.eligibility', path: '/system/eligibility' },
      { name: 'page.menu.lookup', path: '/system/lookup' },
      { name: 'page.menu.accessAudit', path: '/system/audit' },
    ],
  },
];

/** Empty groups disappear along with their unavailable children. */
export function availableMenus(
  has: (capability: string) => boolean,
  legalAccess: boolean,
  items = menus,
  canShow: (path: string) => boolean = () => true,
): MenuRecordRaw[] {
  return items.flatMap((item) => {
    if (item.path.startsWith('/system/legal/') && !legalAccess) return [];
    const capability = routeCapability(item.path);
    if ((capability && !has(capability)) || !canShow(item.path)) return [];
    if (!item.children) return [item];
    const children = availableMenus(has, legalAccess, item.children, canShow);
    return children.length > 0 ? [{ ...item, children }] : [];
  });
}
