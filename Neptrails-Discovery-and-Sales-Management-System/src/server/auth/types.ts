export type AuthRole = {
  id: string;
  name: string;
};

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  roles: AuthRole[];
  permissions: string[];
};

export type AuthSession = {
  id: string;
  userId: string;
  expiresAt: Date;
  user: AuthUser;
};

export type SessionMetadata = {
  ipAddress?: string;
  userAgent?: string;
};
