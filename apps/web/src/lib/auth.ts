export type StoredUser = {
  id: string;
  email: string;
  name: string;
  globalRole: 'super_admin' | 'none';
};

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('token');
}

export function setAuth(token: string, user: StoredUser): void {
  localStorage.setItem('token', token);
  localStorage.setItem('user', JSON.stringify(user));
}

export function clearAuth(): void {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
}

export function getUser(): StoredUser | null {
  if (typeof window === 'undefined') return null;
  const s = localStorage.getItem('user');
  return s ? (JSON.parse(s) as StoredUser) : null;
}

export function isSuperAdmin(): boolean {
  return getUser()?.globalRole === 'super_admin';
}
