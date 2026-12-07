import type { AuthContext } from '@/common/auth';

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}
