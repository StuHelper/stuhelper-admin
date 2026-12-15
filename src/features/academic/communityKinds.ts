export const communityKinds = ['community_post', 'community_comment', 'boya_material'] as const;

export function isCommunityKind(kind?: string) {
  return communityKinds.some((value) => value === kind);
}
