/**
 * Pure authentication identifier and real-email validation helpers for Nessoul.
 *
 * Supports login and password recovery via:
 *  - @usuario (strips ONLY the single leading '@', e.g. @admi, @vendedor1)
 *  - usuario  (e.g. admi, vendedor1)
 *  - correo@empresa.com (valid real email address)
 *
 * Rejects synthetic/non-routable internal domains (@usuarios.nessoul.app)
 * so every Admin-created account has a valid real email for password recovery.
 */

export const NESSOUL_USERNAME_DOMAIN = 'usuarios.nessoul.app';

export const normalizeUsername = (raw: string): string =>
  raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '');

export const isValidUsername = (username: string): boolean =>
  /^[a-z0-9._-]{3,32}$/.test(username);

export const buildInternalUsernameEmail = (username: string): string =>
  `${normalizeUsername(username)}@${NESSOUL_USERNAME_DOMAIN}`;

export const isInternalUsernameEmail = (email: string): boolean =>
  email.trim().toLowerCase().endsWith(`@${NESSOUL_USERNAME_DOMAIN}`);

export const isValidRealEmail = (rawEmail: string): boolean => {
  const clean = rawEmail.trim().toLowerCase();
  if (!clean || clean.length < 5 || clean.length > 160) return false;
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(clean)) return false;
  if (isInternalUsernameEmail(clean)) return false;
  return true;
};

export type ParsedLoginIdentifier =
  | { kind: 'email'; email: string }
  | { kind: 'username'; username: string };

export const parseLoginIdentifier = (rawIdentifier: string): ParsedLoginIdentifier => {
  const trimmed = rawIdentifier.trim();
  if (!trimmed) {
    throw new Error('Ingresa tu correo electrónico o nombre de usuario.');
  }

  // Handle @usuario: strip ONLY the first '@' character and resolve as username
  if (trimmed.startsWith('@')) {
    const withoutFirstAt = trimmed.slice(1).trim();
    if (!withoutFirstAt || withoutFirstAt.includes('@')) {
      throw new Error(
        'Formato de @usuario inválido. Usa solo un "@" al inicio (ej: @admi o @vendedor1).'
      );
    }
    const cleanUsername = normalizeUsername(withoutFirstAt);
    if (!isValidUsername(cleanUsername) || cleanUsername !== withoutFirstAt.toLowerCase()) {
      throw new Error(
        'El nombre de usuario debe tener entre 3 y 32 caracteres (letras, números, punto, guion o guion bajo).'
      );
    }
    return { kind: 'username', username: cleanUsername };
  }

  // Contains '@' after the first character -> treat strictly as email address
  if (trimmed.includes('@')) {
    const cleanEmail = trimmed.toLowerCase();
    if (!isValidRealEmail(cleanEmail)) {
      throw new Error('Ingresa un correo electrónico real válido (ej: correo@empresa.com).');
    }
    return { kind: 'email', email: cleanEmail };
  }

  // Plain username without '@'
  const cleanUsername = normalizeUsername(trimmed);
  if (!isValidUsername(cleanUsername) || cleanUsername !== trimmed.toLowerCase()) {
    throw new Error(
      'El nombre de usuario debe tener entre 3 y 32 caracteres (letras, números, punto, guion o guion bajo).'
    );
  }
  return { kind: 'username', username: cleanUsername };
};

export async function resolveLoginIdentifierWithLookup(params: {
  rawIdentifier: string;
  lookupUsernameEmail: (username: string) => Promise<string | null>;
  bootstrapAdminEmail: string;
}): Promise<{ email: string; username: string | null }> {
  const parsed = parseLoginIdentifier(params.rawIdentifier);
  if (parsed.kind === 'email') {
    return { email: parsed.email, username: null };
  }

  const lookedUp = await params.lookupUsernameEmail(parsed.username);
  if (lookedUp && isValidRealEmail(lookedUp)) {
    return {
      email: lookedUp.trim().toLowerCase(),
      username: parsed.username,
    };
  }

  if (parsed.username === 'admi' || parsed.username === 'admin') {
    return {
      email: params.bootstrapAdminEmail.trim().toLowerCase(),
      username: parsed.username,
    };
  }

  throw new Error(
    `No se encontró el usuario "@${parsed.username}". Verifica el nombre de usuario o ingresa con tu correo electrónico.`
  );
}
