import bcrypt from 'bcrypt';
import { Readable } from 'stream';
import User from '../models/User.js';
import cloudinary from '../configs/cloudinary.js';

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72; // bcrypt ignores anything beyond this
const CLOUDINARY_URL_PREFIX = 'https://res.cloudinary.com/';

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
  const cleanEmail = email.trim();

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

  const user = await User.findOne({ email });
  if (!user)
    return reply.code(401).send({ error: 'Invalid credentials' });

  const match = await bcrypt.compare(password, user.password);
  if (!match)
    return reply.code(401).send({ error: 'Invalid credentials' });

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
    changes.username = username.trim();
  }

  if (bio !== undefined) {
    if (typeof bio !== 'string')
      return reply.code(400).send({ error: 'Invalid bio' });
    changes.bio = bio;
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
  const data = await request.file();
  if (!data) return reply.code(400).send({ error: 'No file provided' });

  // Stream buffer directly to Cloudinary - no disk writes
  const buffer = await data.toBuffer();

  const result = await new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: 'wgwanime/avatars',
        transformation: [{ width: 200, height: 200, crop: 'fill', gravity: 'face' }],
      },
      (err, res) => err ? reject(err) : resolve(res)
    );
    Readable.from(buffer).pipe(stream);
  });

  // Persist URL to user
  const updated = await User.findByIdAndUpdate(
    request.user._id,
    { avatarUrl: result.secure_url },
    { new: true }
  ).select('-password');

  reply.send({ avatarUrl: result.secure_url, user: safeUser(updated) });
}