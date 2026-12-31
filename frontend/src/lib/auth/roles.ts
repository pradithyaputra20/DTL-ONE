export function isSuperAdminRole(role?: string | null): boolean {
  return role === 'super_admin';
}

export function isAdminOnlyRole(role?: string | null): boolean {
  return role === 'admin';
}

export function getHomePathForRole(role?: string | null): string {
  return isAdminOnlyRole(role) ? '/maintenance' : '/';
}

export function canAccessPath(role: string | undefined, pathname: string): boolean {
  if (isSuperAdminRole(role)) return true;

  if (isAdminOnlyRole(role)) {
    const clean = pathname.split('?')[0] || '/';
    return (
      clean === '/maintenance' ||
      clean.startsWith('/maintenance/') ||
      clean === '/settings' ||
      clean.startsWith('/settings/')
    );
  }

  // Fallback for legacy non-admin seeded roles (e.g. 'user')
  return true;
}
