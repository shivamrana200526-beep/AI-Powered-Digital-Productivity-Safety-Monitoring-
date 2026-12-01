import config from '@aipd/config';
import { query } from '../db/index.js';
import { verifyToken, getUserById } from './authService.js';

export async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. Missing or malformed authorization header.' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = verifyToken(token);
    let user = await getUserById(decoded.id);

    // On Vercel serverless without an external DATABASE_URL, /tmp PGlite resets on cold starts.
    // Rehydrate the cryptographically verified JWT user so active sessions do not break mid-flow.
    if (!user && process.env.VERCEL === '1' && !config.databaseUrl && decoded?.id && decoded?.email && decoded?.role) {
      await query(
        `INSERT INTO users (id, role, name, email, password_hash, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         ON CONFLICT DO NOTHING`,
        [
          decoded.id,
          decoded.role,
          decoded.name || 'User',
          decoded.email.toLowerCase(),
          '$2a$10$ephemeralVercelRehydratedUserHash000000000000000000000',
        ]
      );
      user = await getUserById(decoded.id);
    }

    if (!user) {
      return res.status(401).json({ error: 'User account no longer exists.' });
    }
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token.' });
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Forbidden: Access restricted to roles: ${allowedRoles.join(', ')}. Current role: ${req.user.role}`,
      });
    }
    next();
  };
}
