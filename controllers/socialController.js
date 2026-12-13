import User from '../models/User.js';
import Activity from '../models/Activity.js';
import Watchlist from '../models/Watchlist.js';
import Review from '../models/Review.js';

const FEED_PAGE_SIZE = 20;
const MAX_FEED_PAGE = 500;
const MAX_USERNAME_LENGTH = 100;
const MAX_SEARCH_LENGTH = 50;
const MAX_PUBLIC_WATCHLIST = 200;
const FOLLOW_PAGE_SIZE = 50;
const MAX_FOLLOW_PAGE = 500;



const STATUSES = ['watching', 'completed', 'planning', 'paused', 'dropped'];

// Strict on purpose: Mongoose's own check also accepts any 12-character string.
function isUserId(value) {
  return typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
}

/**
 * These routes are public, but some responses depend on who is asking. This
 * returns the viewer's id, or null for a visitor or an invalid token.
 */
async function getViewerId(request) {
  try {
    await request.jwtVerify();

    return String(request.user.id);
  } catch {
    return null;
  }
}

export async function followUser(request, reply) {
  const targetId = request.params.userId;
  const me = request.user;

  if (!isUserId(targetId)) {
    return reply.code(400).send({ error: 'Invalid user ID' });
  }

  if (targetId === me._id.toString()) {
    return reply.code(400).send({ error: 'You cannot follow yourself' });
  }

  const target = await User.findById(targetId).select('username');

  if (!target) {
    return reply.code(404).send({ error: 'User not found' });
  }

  const alreadyFollowing = me.following
    .some((id) => id.toString() === targetId);

  if (alreadyFollowing) {
    return reply.code(409).send({ error: 'Already following' });
  }

  await User.findByIdAndUpdate(me._id, {
    $addToSet: { following: targetId },
  });

  await User.findByIdAndUpdate(targetId, {
    $addToSet: { followers: me._id },
  });

  return reply.send({ message: `Now following ${target.username}` });
}

export async function unfollowUser(request, reply) {
  const targetId = request.params.userId;
  const me = request.user;

  if (!isUserId(targetId)) {
    return reply.code(400).send({ error: 'Invalid user ID' });
  }

  await User.findByIdAndUpdate(me._id, {
    $pull: { following: targetId },
  });

  await User.findByIdAndUpdate(targetId, {
    $pull: { followers: me._id },
  });

  return reply.send({ message: 'Unfollowed' });
}

export async function getFeed(request, reply) {
  const page = Number.parseInt(request.query.page ?? '1', 10);

  if (!Number.isSafeInteger(page) || page < 1 || page > MAX_FEED_PAGE) {
    return reply.code(400).send({ error: 'Invalid page number' });
  }

  const skip = (page - 1) * FEED_PAGE_SIZE;
  const me = request.user;

  // One extra row tells us whether there is another page.
  const rows = await Activity.find({
    userId: { $in: me.following },
  })
    .populate('userId', 'username avatarUrl')
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(FEED_PAGE_SIZE + 1);

  const hasMore = rows.length > FEED_PAGE_SIZE;

  const items = rows
    .slice(0, FEED_PAGE_SIZE)
    .filter((activity) => activity.userId)
    .map((activity) => ({
      _id: activity._id,
      action: activity.action,
      malId: activity.malId,
      animeTitle: activity.animeTitle,
      imageUrl: activity.imageUrl,
      createdAt: activity.createdAt,
      user: {
        username: activity.userId.username,
        avatarUrl: activity.userId.avatarUrl,
      },
    }));

  return reply.send({ data: items, hasMore });
}

export async function getPublicProfile(request, reply) {
  const username = request.params.username;

  if (typeof username !== 'string' || !username || username.length > MAX_USERNAME_LENGTH) {
    return reply.code(404).send({ error: 'User not found' });
  }

  const user = await User.findOne({ username })
    .select('username avatarUrl bio watchlistPublic followers following createdAt');

  if (!user) {
    return reply.code(404).send({ error: 'User not found' });
  }

  const viewerId = await getViewerId(request);
  const isMe = viewerId === user._id.toString();
  const canSeeList = user.watchlistPublic === true || isMe;

  const [reviewCount, grouped, entries] = await Promise.all([
    Review.countDocuments({ userId: user._id }),
    canSeeList
      ? Watchlist.aggregate([
        { $match: { userId: user._id } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ])
      : [],
    canSeeList
      ? Watchlist.find({ userId: user._id })
        .sort({ updatedAt: -1 })
        .limit(MAX_PUBLIC_WATCHLIST)
        .select('malId title imageUrl totalEpisodes progress status updatedAt')
      : [],
  ]);

  let stats = null;

  if (canSeeList) {
    stats = Object.fromEntries(STATUSES.map((status) => [status, 0]));

    for (const row of grouped) {
      if (row._id in stats) {
        stats[row._id] = row.count;
      }
    }

    stats.total = STATUSES.reduce((sum, status) => sum + stats[status], 0);
  }

  return reply.send({
    data: {
      _id: user._id,
      username: user.username,
      avatarUrl: user.avatarUrl,
      bio: user.bio,
      createdAt: user.createdAt,
      followersCount: user.followers.length,
      followingCount: user.following.length,
      watchlistPublic: user.watchlistPublic === true,
      isMe,
      isFollowing: viewerId !== null
        && user.followers.some((id) => id.toString() === viewerId),
      reviewCount,
      stats,
      watchlist: canSeeList ? entries : null,
    },
  });
}

export async function searchUsers(request, reply) {
  const q = typeof request.query.q === 'string'
    ? request.query.q.trim().slice(0, MAX_SEARCH_LENGTH)
    : '';

  if (!q) {
    return reply.send({ data: [] });
  }

  const users = await User.find({
    username: {
      $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      $options: 'i',
    },
  })
    .select('username avatarUrl bio')
    .limit(20);

  let myFollowing = [];
  const viewerId = await getViewerId(request);

  if (viewerId) {
    const me = await User.findById(viewerId).select('following');

    myFollowing = me?.following.map((id) => id.toString()) ?? [];
  }

  const data = users.map((user) => ({
    _id: user._id,
    username: user.username,
    avatarUrl: user.avatarUrl,
    bio: user.bio,
    isFollowing: myFollowing.includes(user._id.toString()),
  }));

  return reply.send({ data });
}

async function listConnections(request, reply, field) {
  if (!isUserId(request.params.userId)) {
    return reply.code(400).send({ error: 'Invalid user ID' });
  }

  const page = Number.parseInt(request.query.page ?? '1', 10);

  if (!Number.isSafeInteger(page) || page < 1 || page > MAX_FOLLOW_PAGE) {
    return reply.code(400).send({ error: 'Invalid page number' });
  }

  const skip = (page - 1) * FOLLOW_PAGE_SIZE;

  // Only the ids for this page leave the database. One extra id tells us
  // whether there is another page.
  const user = await User.findById(request.params.userId).select({
    [field]: { $slice: [skip, FOLLOW_PAGE_SIZE + 1] },
  });

  if (!user) {
    return reply.code(404).send({ error: 'User not found' });
  }

  const ids = user[field];
  const hasMore = ids.length > FOLLOW_PAGE_SIZE;
  const pageIds = ids.slice(0, FOLLOW_PAGE_SIZE);

  const found = await User.find({ _id: { $in: pageIds } }).select('username avatarUrl');
  const byId = new Map(found.map((entry) => [entry._id.toString(), entry]));

  // Keeps the stored order, and skips accounts that no longer exist.
  const data = pageIds
    .map((id) => byId.get(id.toString()))
    .filter(Boolean);

  return reply.send({ data, hasMore });
}

export function getFollowers(request, reply) {
  return listConnections(request, reply, 'followers');
}

export function getFollowing(request, reply) {
  return listConnections(request, reply, 'following');
}