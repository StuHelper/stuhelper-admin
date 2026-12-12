import type { RouteRecordRaw } from 'vue-router';

import { createRouter, createWebHistory } from 'vue-router';

import { withAdminSchool } from '#/features/academic/scoped-route';
import NotFoundView from '#/features/overview/NotFoundView.vue';

import { pageTitles } from '../navigation';

const academic = {
  moderation: withAdminSchool('moderation.manage', () => import('#/features/academic/ModerationView.vue')),
};

const children: RouteRecordRaw[] = [
  {
    path: 'system/legal',
    redirect: { name: 'LegalDocuments' },
    meta: { hideInBreadcrumb: true, title: 'siteDocuments.title' },
    component: () => import('#/features/legal/LegalSessionScope.vue'),
    children: [
      { name: 'LegalDocuments', path: 'documents', component: () => import('#/features/legal/DocumentsView.vue'), meta: { title: 'siteDocuments.title' } },
      { name: 'LegalVariables', path: 'variables', component: () => import('#/features/legal/VariablesView.vue'), meta: { title: 'page.menu.legalVariables' } },
    ],
  },
  { name: 'PolicyCenter', path: 'system/policies', component: () => import('#/features/policies/PolicyCenterView.vue'), meta: { title: 'policyCenter.title' } },
  { name: 'UserOverview', path: 'users/:principal', component: () => import('#/features/users/UserOverviewView.vue'), props: true, meta: { title: 'userOverview.title' } },
  { name: 'UserLookupAlias', path: 'users/query', redirect: '/system/lookup' },
  { name: 'RuntimeSettings', path: 'system/operations', component: () => import('#/features/access/RuntimeSettingsView.vue'), meta: { title: 'navigation.operations' } },
  { name: 'MediaQuotaSettings', path: 'system/media-quotas', component: () => import('#/features/media/QuotaSettingsView.vue'), meta: { title: 'mediaQuotas.title' } },
  { name: 'InformationQuerySettings', path: 'system/information-query-settings', component: () => import('#/features/information-query/SettingsView.vue'), meta: { title: 'informationQuerySettings.title' } },
  { name: 'RecommendationSettings', path: 'system/recommendation-settings', component: () => import('#/features/academic/RecommendationSettings.vue'), meta: { title: 'recommendationSettings.title' } },
  { name: 'HeatWeights', path: 'system/heat-weights', component: () => import('#/features/academic/HeatWeightsView.vue'), meta: { title: 'heatWeights.title' } },
  { name: 'NotificationSettings', path: 'system/notification-settings', component: () => import('#/features/notifications-settings/NotificationSettingsView.vue'), meta: { title: 'notificationSettings.title' } },
  { name: 'ResourcePolicy', path: 'resources/upload-settings', component: () => import('#/features/resources/PolicyView.vue'), meta: { title: 'resourcePolicy.title' } },
  { name: 'CatalogDirectoryProjection', path: 'catalog/directory-projection', component: withAdminSchool('catalog.maintain', () => import('#/features/academic/DirectoryProjectionView.vue')), meta: { title: 'directoryProjection.title' } },
 { name: 'Feedback', path: 'moderation/feedback', component: () => import('#/features/feedback/FeedbackView.vue'), meta: { title: 'page.feedback.title' } },
 {name:'SessionSettings',path:'system/sessions',component:()=>import('#/features/sessions/SessionSettingsView.vue'),meta:{title:'page.sessionPolicy.title'}},
  { name: 'AccessGuard', path: 'system/access-guard', alias: '/guard', component: () => import('#/features/guard/AccessGuardView.vue'), meta: { title: 'page.accessGuard.title' } },
  { name: 'EventRetries', path: 'system/event-retries', component: () => import('#/features/event-retries/EventRetriesView.vue'), meta: { title: 'page.eventRetries.title' } },
  { name: 'AccountClosures', path: 'system/closures', component: () => import('#/features/closures/ClosuresView.vue'), meta: { title: 'page.closures.title' } },
  { name: 'ClosureAudit', path: 'system/closure-audit', component: () => import('#/features/closures/ClosureAuditView.vue'), meta: { title: 'page.closureAudit.title' } },
  { name: 'Overview', path: '', component: () => import('#/features/overview/OverviewView.vue'), meta: { title: 'page.menu.overview', affixTab: true } },
  { name: 'ModerationQueue', path: 'moderation/queue', component: () => import('#/features/academic/ModerationWorkbench.vue'), meta: { title: 'page.menu.moderationQueue' } },
  { name: 'ReadingCases', path: 'moderation/reading-cases', component: () => import('#/features/guard/ReadingCasesView.vue'), meta: { title: 'page.readingCases.title' } },
  { name: 'ModerationContent', path: 'moderation/content', component: academic.moderation, props: { mode: 'content' }, meta: { title: 'page.menu.moderationContent' } },
  { name: 'ModerationPolicies', path: 'moderation/policies', component: withAdminSchool('moderation.configure', () => import('#/features/academic/PolicyView.vue')), meta: { title: 'page.menu.moderationPolicies' } },
  { name: 'ModerationPresentation', path: 'moderation/presentation', component: withAdminSchool('reviews.configure', () => import('#/features/academic/PresentationView.vue')), meta: { title: 'page.menu.moderationPresentation' } },
  { name: 'Catalog', path: 'catalog', component: withAdminSchool('catalog.maintain', () => import('#/features/academic/CatalogView.vue')), meta: { title: 'page.menu.catalog' } },
  { name: 'CatalogTimetable', path: 'catalog/timetable', component: withAdminSchool('catalog.maintain', () => import('#/features/academic/TimetableView.vue')), meta: { title: 'page.menu.catalogTimetable' } },
  { name: 'CatalogImports', path: 'catalog/imports', component: withAdminSchool('catalog.import', () => import('#/features/academic/ImportView.vue')), meta: { title: 'page.menu.catalogImports' } },
  { name: 'CatalogTeacherSites', path: 'catalog/teacher-sites', component: withAdminSchool('catalog.teacher-sites.read', () => import('#/features/academic/TeacherSitesView.vue')), meta: { title: 'page.menu.catalogTeacherSites' } },
  { name: 'TeacherHomepageMatching', path: 'catalog/teacher-sites/matching', component: withAdminSchool('catalog.teacher-sites.read', () => import('#/features/teacher-homepage/MatchingView.vue')), meta: { title: 'page.teacherHomepage.nav.matching' } },
  { name: 'TeacherHomepageSettings', path: 'catalog/teacher-sites/settings', component: withAdminSchool('catalog.maintain', () => import('#/features/teacher-homepage/SettingsView.vue')), meta: { title: 'page.teacherHomepage.nav.settings' } },
  { name: 'TeacherHomepageProfile', path: 'catalog/teacher-sites/profile', component: withAdminSchool('catalog.maintain', () => import('#/features/teacher-homepage/ProfileView.vue')), meta: { title: 'page.teacherHomepage.nav.profile' } },
  { name: 'TeacherHomepageRequests', path: 'catalog/teacher-sites/requests', component: withAdminSchool('catalog.maintain', () => import('#/features/teacher-homepage/RequestsView.vue')), meta: { title: 'page.teacherHomepage.nav.requests' } },
  { name: 'Resources', path: 'resources', component: withAdminSchool('resources.manage', () => import('#/features/resources/ResourcesView.vue')), meta: { title: 'page.menu.resources' } },
  { name: 'ResourceReviews', path: 'resources/reviews', component: withAdminSchool('moderation.manage', () => import('#/features/resources/ReviewView.vue')), meta: { title: 'page.menu.resourceReviews' } },
  { name: 'ResourceCategories', path: 'resources/categories', component: () => import('#/features/resources/CategoriesView.vue'), meta: { title: 'page.menu.resourceCategories' } },
  { name: 'ResourceDirectories', path: 'resources/directories', component: withAdminSchool('resources.directories.manage', () => import('#/features/resources/DirectoriesView.vue')), meta: { title: 'page.menu.resourceDirectories' } },
  { name: 'Verification', path: 'verification', component: () => import('#/features/verification/VerificationView.vue'), meta: { title: 'page.menu.verification' } },
  { name: 'TeacherVerification', path: 'verification/teachers', component: () => import('#/features/verification/TeacherView.vue'), meta: { title: 'page.menu.teacherVerification' } },
  { name: 'BillingRefunds', path: 'billing/refunds', component: () => import('#/features/billing/RefundsView.vue'), meta: { title: 'page.menu.billingRefunds' } },
  { name: 'BillingAccounts', path: 'billing/accounts', component: () => import('#/features/billing/AccountView.vue'), meta: { title: 'page.menu.billingAccounts' } },
  { name: 'BillingMemberships', path: 'billing/memberships', component: () => import('#/features/billing/MembershipsView.vue'), meta: { title: 'page.menu.billingMemberships' } },
  { name: 'BillingConfig', path: 'billing/config', component: () => import('#/features/billing/ConfigView.vue'), meta: { title: 'page.menu.billingConfig' } },
  { name: 'AccessRoles', path: 'system/roles', component: () => import('#/features/access/RolesView.vue'), meta: { title: 'page.menu.accessRoles' } },
  { name: 'ActionEligibility', path: 'system/eligibility', component: withAdminSchool('platform.eligibility.manage', () => import('#/features/eligibility/EligibilityView.vue')), meta: { title: 'page.menu.eligibility' } },
  { name: 'InformationLookup', path: 'system/lookup', component: () => import('#/features/information-query/LookupView.vue'), meta: { title: 'page.menu.lookup' } },
  { name: 'AccessAudit', path: 'system/audit', component: () => import('#/features/access/AuditView.vue'), meta: { title: 'page.menu.accessAudit' } },
  { name: 'QqGroups', path: 'qq/groups', component: () => import('#/features/groups/GroupsView.vue'), meta: { title: 'page.menu.qqGroups' } },
  { name: 'QqGroupArchiveSettings', path: 'qq/groups/operations/archive-settings', component: () => import('#/features/groups/ArchiveSettingsView.vue'), meta: { title: 'groupArchiveSettings.title' } },
  { name: 'QqGroup', path: 'qq/groups/:id', component: () => import('#/features/groups/GroupView.vue'), props: true, meta: { title: 'page.menu.qqGroups' } },
  { name: 'QqGroupSettings', path: 'qq/groups/:id/settings', component: () => import('#/features/groups/SettingsView.vue'), props: true, meta: { title: 'page.menu.qqGroups' } },
  { name: 'QqBinding', path: 'qq-binding', component: () => import('#/features/qq-binding/BindingView.vue'), meta: { title: 'page.menu.qqBinding' } },
  { name: 'OpenPlatform', path: 'open-platform', component: () => import('#/features/open-platform/AppsView.vue'), meta: { title: 'page.menu.openPlatform' } },
  { name: 'OpenPlatformOverdue', path: 'open-platform/overdue', component: () => import('#/features/open-platform/OverdueNoticesView.vue'), meta: { title: 'page.openPlatform.overdue.title' } },
  { name: 'Storage', path: 'storage', component: () => import('#/features/storage/StorageView.vue'), meta: { title: 'page.menu.storage' } },
  { name: 'StorageCustody', path: 'storage/custody', component: () => import('#/features/storage/CustodyView.vue'), meta: { title: 'page.menu.custody' } },
  { name: 'StorageContributions', path: 'storage/contributions', component: () => import('#/features/storage/ContributionsView.vue'), meta: { title: 'page.menu.contributions' } },
  { name: 'StorageAdmissions', path: 'storage/admissions', component: () => import('#/features/storage/AdmissionsView.vue'), meta: { title: 'page.admissions.title' } },
  { name: 'StorageRestrictedIntake', path: 'storage/restricted-intake', component: () => import('#/features/storage/RestrictedIntakeView.vue'), meta: { title: 'restrictedIntake.title' } },
];

function applyMenuTitles(routes: RouteRecordRaw[], parent = ''): RouteRecordRaw[] {
  for (const route of routes) {
    const path = route.path ? `${parent}/${route.path}` : parent || '/';
    const menuTitle = pageTitles[path];
    if (menuTitle) route.meta = { ...route.meta, title: menuTitle, menuTitle };
    if (route.children) applyMenuTitles(route.children, path);
  }
  return routes;
}

/**
 * Routes carry no local role or access flag: every page asks the server, and
 * an unauthorized response clears the page's data.
 */
export const router = createRouter({
  history: createWebHistory(import.meta.env.VITE_BASE),
  routes: [
    {
      name: 'Root',
      path: '/',
      component: () => import('#/layouts/basic.vue'),
      // Language changes update the URL without replacing the active page.
      meta: { fullPathKey: false, hideInBreadcrumb: true, title: 'page.framework.title' },
      children: applyMenuTitles(children),
    },
    { name: 'NotFound', path: '/:pathMatch(.*)*', component: NotFoundView, meta: { title: 'page.framework.unavailable' } },
  ],
  scrollBehavior: () => ({ top: 0 }),
});
