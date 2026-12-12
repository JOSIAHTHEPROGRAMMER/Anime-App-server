import bcrypt from 'bcrypt';
import { Readable } from 'stream';
import User from '../models/User.js';
import cloudinary from '../configs/cloudinary.js';

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72; // bcrypt ignores anything beyond this
const MAX_USERNAME_LENGTH = 30;
const MAX_EMAIL_LENGTH = 254;
const MAX_BIO_LENGTH = 300;
const USERNAME_PATTERN = /^[\w.-]+$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CLOUDINARY_URL_PREFIX = 'https://res.cloudinary.com/';

// ---------------------------------------------------------------------------
// Per-account login throttle
//
// Counts failed attempts per email in memory. State lives in this server
// instance only: on serverless it resets on cold starts and each instance keeps
// its own count, so this is a speed bump, not a wall.
// ---------------------------------------------------------------------------

const DEFAULT_LOGIN_MAX_FAILURES = 8;
const DEFAULT_LOGIN_LOCK_MINUTES = 15;
const MAX_THROTTLE_ENTRIES = 5000;

/** @type {Map<string, { failures: number, windowStart: number, lockedUntil: number }>} */
const loginAttempts = new Map();

// Read at call time so values from .env are used however the file is loaded.
function readPositiveInt(name, fallback) {
  const value = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function maxLoginFailures() {
  return readPositiveInt('LOGIN_MAX_FAILURES', DEFAULT_LOGIN_MAX_FAILURES);
}

function lockDurationMs() {
  return readPositiveInt('LOGIN_LOCK_MINUTES', DEFAULT_LOGIN_LOCK_MINUTES) * 60_000;
}

function throttleKey(email) {
  return email.trim().toLowerCase().slice(0, MAX_EMAIL_LENGTH);
}

function isExpired(entry, now, lockMs) {
  return entry.lockedUntil
    ? entry.lockedUntil <= now
    : now - entry.windowStart >= lockMs;
}

/** Milliseconds left on an active lock, or 0 when the account is not locked. */
function lockRemainingMs(key, now) {
  const entry = loginAttempts.get(key);
  if (!entry) return 0;

  if (isExpired(entry, now, lockDurationMs())) {
    loginAttempts.delete(key);
    return 0;
  }

  return entry.lockedUntil > now ? entry.lockedUntil - now : 0;
}

function recordFailedLogin(key, now) {
  const lockMs = lockDurationMs();
  let entry = loginAttempts.get(key);

  if (!entry || isExpired(entry, now, lockMs))
    entry = { failures: 0, windowStart: now, lockedUntil: 0 };

  entry.failures += 1;
  if (entry.failures >= maxLoginFailures()) entry.lockedUntil = now + lockMs;

  // Delete first so the entry moves to the end and the oldest stays first.
  loginAttempts.delete(key);
  loginAttempts.set(key, entry);

  if (loginAttempts.size > MAX_THROTTLE_ENTRIES) {
    for (const [storedKey, stored] of loginAttempts) {
      if (isExpired(stored, now, lockMs)) loginAttempts.delete(storedKey);
    }

    while (loginAttempts.size > MAX_THROTTLE_ENTRIES) {
      const oldest = loginAttempts.keys().next().value;
      loginAttempts.delete(oldest);
    }
  }
}

function clearFailedLogins(key) {
  loginAttempts.delete(key);
}

// Compared against when the email does not exist, so a missing account takes
// about as long to answer as a wrong password. Same cost factor as register.
let dummyHashPromise;
function getDummyHash() {
  dummyHashPromise ??= bcrypt.hash('not-a-real-password', 10);
  return dummyHashPromise;
}

function lockedMessage(remainingMs) {
  const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));
  return `Too many failed attempts. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

// ---------------------------------------------------------------------------

function signToken(app, user) {
  return app.jwt.sign({ id: user._id }, { expiresIn: '7d' });
}

function safeUser(user) {
  return {
    _id: user._id,
    username: user.username,
    email: user.email,
    avatarUrl: user.avatarUrl,
    bio: user.bio,
    watchlistPublic: user.watchlistPublic === true,
  };
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isDuplicateKeyError(error) {
  return error?.code === 11000;
}

function isValidUsername(value) {
  return value.length >= 1
    && value.length <= MAX_USERNAME_LENGTH
    && USERNAME_PATTERN.test(value);
}

function isValidEmail(value) {
  return value.length <= MAX_EMAIL_LENGTH && EMAIL_PATTERN.test(value);
}

/**
 * Identifies an image by its first bytes. The browser's reported type is only
 * a claim and is never used.
 */
function detectImageType(buffer) {
  if (
    buffer.length >= 3
    && buffer[0] === 0xff
    && buffer[1] === 0xd8
    && buffer[2] === 0xff
  ) {
    return 'image/jpeg';
  }

  if (
    buffer.length >= 8
    && buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    )
  ) {
    return 'image/png';
  }

  if (
    buffer.length >= 12
    && buffer.toString('ascii', 0, 4) === 'RIFF'
    && buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

export async function register(request, reply) {
  const { username, email, password } = request.body ?? {};

  if (![username, email, password].every(isNonEmptyString))
    return reply.code(400).send({ error: 'All fields are required' });

  if (password.length < MIN_PASSWORD_LENGTH)
    return reply
      .code(400)
      .send({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` });

  if (Buffer.byteLength(password) > MAX_PASSWORD_BYTES)
    return reply.code(400).send({ error: 'Password is too long' });

  const cleanUsername = username.trim();
  const cleanEmail = email.trim().toLowerCase();

  if (!isValidUsername(cleanUsername))
    return reply.code(400).send({
      error: `Username must be 1 to ${MAX_USERNAME_LENGTH} letters, numbers, dots, dashes or underscores`,
    });

  if (!isValidEmail(cleanEmail))
    return reply.code(400).send({ error: 'Enter a valid email address' });

  const exists = await User.findOne({
    $or: [{ email: cleanEmail }, { username: cleanUsername }],
  });
  if (exists)
    return reply.code(409).send({ error: 'Email or username already in use' });

  const hashed = await bcrypt.hash(password, 10);

  let user;
  try {
    user = await User.create({
      username: cleanUsername,
      email: cleanEmail,
      password: hashed,
    });
  } catch (error) {
    if (isDuplicateKeyError(error))
      return reply.code(409).send({ error: 'Email or username already in use' });
    throw error;
  }

  const token = signToken(request.server, user);

  reply.code(201).send({ token, user: safeUser(user) });
}

export async function login(request, reply) {
  const { email, password } = request.body ?? {};

  if (!isNonEmptyString(email) || typeof password !== 'string' || !password)
    return reply.code(400).send({ error: 'Email and password are required' });

  const cleanEmail = email.trim().toLowerCase();
  const key = throttleKey(email);
  const now = Date.now();

  // A locked account is refused before any database or bcrypt work.
  const remainingMs = lockRemainingMs(key, now);
  if (remainingMs > 0)
    return reply
      .code(429)
      .header('Retry-After', Math.ceil(remainingMs / 1000))
      .send({ error: lockedMessage(remainingMs) });

  const user = await User.findOne({ email: cleanEmail });

  // Unknown email and wrong password take the same path and give the same
  // answer, so nothing reveals which emails have accounts.
  const match = await bcrypt.compare(password, user ? user.password : await getDummyHash());

  if (!user || !match) {
    recordFailedLogin(key, now);
    return reply.code(401).send({ error: 'Invalid credentials' });
  }

  clearFailedLogins(key);

  const token = signToken(request.server, user);
  reply.send({ token, user: safeUser(user) });
}

export async function getMe(request, reply) {
  reply.send({ user: safeUser(request.user) });
}

export async function updateMe(request, reply) {
  const { username, avatarUrl, bio, watchlistPublic } = request.body ?? {};
  const changes = {};

  if (username !== undefined) {
    if (!isNonEmptyString(username))
      return reply.code(400).send({ error: 'Invalid username' });

    const cleanUsername = username.trim();

    // An unchanged name always passes, so accounts created before the rules
    // existed can still save their other settings.
    if (cleanUsername !== request.user.username) {
      if (!isValidUsername(cleanUsername))
        return reply.code(400).send({
          error: `Username must be 1 to ${MAX_USERNAME_LENGTH} letters, numbers, dots, dashes or underscores`,
        });

      changes.username = cleanUsername;
    }
  }

  if (bio !== undefined) {
    if (typeof bio !== 'string' || bio.trim().length > MAX_BIO_LENGTH)
      return reply.code(400).send({ error: 'Invalid bio' });
    changes.bio = bio.trim();
  }

  if (avatarUrl !== undefined) {
    // Only images we uploaded ourselves, or an empty string to clear it.
    if (
      typeof avatarUrl !== 'string' ||
      (avatarUrl !== '' && !avatarUrl.startsWith(CLOUDINARY_URL_PREFIX))
    )
      return reply.code(400).send({ error: 'Invalid avatar URL' });
    changes.avatarUrl = avatarUrl;
  }

  if (watchlistPublic !== undefined) {
    // A real boolean only, so the string "false" can't be stored as true.
    if (typeof watchlistPublic !== 'boolean')
      return reply.code(400).send({ error: 'Invalid watchlist visibility' });
    changes.watchlistPublic = watchlistPublic;
  }

  try {
    const updated = await User.findByIdAndUpdate(request.user._id, changes, {
      new: true,
      runValidators: true,
    }).select('-password');

    reply.send({ user: safeUser(updated) });
  } catch (error) {
    if (isDuplicateKeyError(error))
      return reply.code(409).send({ error: 'Username already in use' });
    throw error;
  }
}

// Upload avatar to Cloudinary, save URL to user
export async function uploadAvatar(request, reply) {
  if (!request.isMultipart())
    return reply.code(415).send({ error: 'Send the image as a file upload' });

  const data = await request.file();
  if (!data) return reply.code(400).send({ error: 'No file provided' });

  let buffer;

  try {
    buffer = await data.toBuffer();
  } catch (error) {
    if (error?.code === 'FST_REQ_FILE_TOO_LARGE')
      return reply.code(413).send({ error: 'That image is too large' });
    throw error;
  }

  if (data.file.truncated)
    return reply.code(413).send({ error: 'That image is too large' });

  if (buffer.length === 0)
    return reply.code(400).send({ error: 'No file provided' });

  if (!detectImageType(buffer))
    return reply.code(400).send({ error: 'Use a JPG, PNG or WebP image' });

  let result;

  try {
    // Stream buffer directly to Cloudinary - no disk writes
    result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: 'wgwanime/avatars',
          resource_type: 'image',
          allowed_formats: ['jpg', 'png', 'webp'],
          transformation: [{ width: 200, height: 200, crop: 'fill', gravity: 'face' }],
        },
        (err, res) => err ? reject(err) : resolve(res)
      );
      Readable.from(buffer).pipe(stream);
    });
  } catch (error) {
    request.log.error({ err: error }, 'Avatar upload to Cloudinary failed');

    return reply.code(502).send({ error: 'Could not upload that image right now' });
  }

  // Persist URL to user
  const updated = await User.findByIdAndUpdate(
    request.user._id,
    { avatarUrl: result.secure_url },
    { new: true }
  ).select('-password');

  reply.send({ avatarUrl: result.secure_url, user: safeUser(updated) });
}