import Watchlist from '../models/Watchlist.js';
import Activity from '../models/Activity.js';

const STATUSES = ['watching', 'completed', 'planning', 'paused', 'dropped'];
const MAX_TITLE_LENGTH = 300;
const MAX_IMAGE_URL_LENGTH = 500;
const MAX_EPISODES = 20000;

function getAnimeIdentity(params = {}, body = {}) {
  const provider = String(
    body.provider ?? params.provider ?? process.env.ANIME_PROVIDER ?? 'tenrai',
  ).trim().toLowerCase();

  const rawProviderId = body.providerId
    ?? params.providerId
    ?? body.malId
    ?? params.malId;

  if (!/^[a-z0-9-]{1,30}$/.test(provider)) {
    return null;
  }

  if (rawProviderId === undefined || rawProviderId === null) {
    return null;
  }

  const providerId = String(rawProviderId).trim();

  if (!/^[A-Za-z0-9_-]{1,64}$/.test(providerId)) {
    return null;
  }

  const rawMalId = body.malId ?? params.malId;
  const malId = rawMalId !== undefined && rawMalId !== null
    ? Number(rawMalId)
    : null;

  return {
    provider,
    providerId,
    malId: Number.isSafeInteger(malId) && malId > 0 ? malId : null,
  };
}

function getIdentityFilter(userId, identity) {
  return {
    userId,
    provider: identity.provider,
    providerId: identity.providerId,
  };
}

function actionLabel(status) {
  const labels = {
    watching: 'started watching',
    completed: 'completed',
    planning: 'plans to watch',
    paused: 'put on hold',
    dropped: 'dropped',
  };

  return labels[status] ?? 'updated';
}

function isValidStatus(status) {
  return STATUSES.includes(status);
}

function isEpisodeCount(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_EPISODES;
}

function isValidImageUrl(value) {
  if (value === '') {
    return true;
  }

  if (typeof value !== 'string' || value.length > MAX_IMAGE_URL_LENGTH) {
    return false;
  }

  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

// Status entries only: a review's entry belongs to the review, not the list.
function statusActivityFilter(userId, entry) {
  return {
    userId,
    provider: entry.provider,
    providerId: entry.providerId,
    action: { $ne: 'reviewed' },
  };
}

/**
 * The feed shows each person's latest status for an anime, not a history, so
 * recording a new one replaces the old ones. A feed failure never fails the
 * request: the list change is already saved.
 */
async function recordActivity(request, entry) {
  try {
    await Activity.deleteMany(statusActivityFilter(request.user._id, entry));

    await Activity.create({
      userId: request.user._id,
      action: actionLabel(entry.status),
      provider: entry.provider,
      providerId: entry.providerId,
      malId: entry.malId,
      animeTitle: entry.title,
      imageUrl: entry.imageUrl,
    });
  } catch (error) {
    request.log.warn({ err: error }, 'Could not record watchlist activity');
  }
}

// An anime taken off the list shouldn't linger in followers' feeds.
async function clearActivity(request, entry) {
  try {
    await Activity.deleteMany(statusActivityFilter(request.user._id, entry));
  } catch (error) {
    request.log.warn({ err: error }, 'Could not remove watchlist activity');
  }
}

export async function getWatchlist(request, reply) {
  const { status } = request.query;
  const filter = { userId: request.user._id };

  if (status !== undefined) {
    if (!isValidStatus(status)) {
      return reply.code(400).send({ error: 'Invalid watchlist status' });
    }

    filter.status = status;
  }

  const data = await Watchlist.find(filter).sort({ updatedAt: -1 });

  return reply.send({ data });
}

export async function getEntry(request, reply) {
  const identity = getAnimeIdentity(request.params);

  if (!identity) {
    return reply.code(400).send({ error: 'Anime ID is required' });
  }

  const entry = await Watchlist.findOne(
    getIdentityFilter(request.user._id, identity),
  );

  if (!entry) {
    return reply.code(404).send({ error: 'Entry not found' });
  }

  return reply.send(entry);
}

export async function upsertEntry(request, reply) {
  const {
    title,
    imageUrl,
    totalEpisodes,
    status,
    progress,
  } = request.body ?? {};

  const identity = getAnimeIdentity({}, request.body ?? {});

  if (!identity) {
    return reply.code(400).send({ error: 'Anime ID is required' });
  }

  if (
    typeof title !== 'string' ||
    !title.trim() ||
    title.trim().length > MAX_TITLE_LENGTH
  ) {
    return reply.code(400).send({ error: 'Anime title is required' });
  }

  if (status !== undefined && !isValidStatus(status)) {
    return reply.code(400).send({ error: 'Invalid watchlist status' });
  }

  if (imageUrl !== undefined && !isValidImageUrl(imageUrl)) {
    return reply.code(400).send({ error: 'Invalid image URL' });
  }

  if (totalEpisodes !== undefined && !isEpisodeCount(totalEpisodes)) {
    return reply.code(400).send({ error: 'Invalid total episodes' });
  }

  if (progress !== undefined && !isEpisodeCount(progress)) {
    return reply.code(400).send({ error: 'Invalid episode progress' });
  }

  const filter = getIdentityFilter(request.user._id, identity);
  const existingEntry = await Watchlist.findOne(filter);

  // 0 means the total is unknown, so there is nothing to cap against.
  const knownTotal = totalEpisodes ?? existingEntry?.totalEpisodes ?? 0;

  if (progress !== undefined && knownTotal > 0 && progress > knownTotal) {
    return reply.code(400).send({
      error: 'Progress cannot exceed the total number of episodes',
    });
  }

  // Only fields that were sent are changed. On insert, the filter fields
  // (user, provider, providerId) are copied in by the upsert itself.
  const entry = await Watchlist.findOneAndUpdate(
    filter,
    {
      title: title.trim(),
      ...(identity.malId !== null && { malId: identity.malId }),
      ...(imageUrl !== undefined && { imageUrl }),
      ...(totalEpisodes !== undefined && { totalEpisodes }),
      ...(status !== undefined && { status }),
      ...(progress !== undefined && { progress }),
    },
    {
      upsert: true,
      new: true,
      runValidators: true,
      setDefaultsOnInsert: true,
    },
  );

  const statusChanged = existingEntry !== null
    && status !== undefined
    && status !== existingEntry.status;

  if (!existingEntry || statusChanged) {
    await recordActivity(request, entry);
  }

  return reply.code(existingEntry ? 200 : 201).send(entry);
}

export async function updateEntry(request, reply) {
  const { status, progress } = request.body ?? {};
  const identity = getAnimeIdentity(request.params, request.body ?? {});

  if (!identity) {
    return reply.code(400).send({ error: 'Anime ID is required' });
  }

  if (status === undefined && progress === undefined) {
    return reply.code(400).send({ error: 'No updates provided' });
  }

  if (status !== undefined && !isValidStatus(status)) {
    return reply.code(400).send({ error: 'Invalid watchlist status' });
  }

  if (progress !== undefined && !isEpisodeCount(progress)) {
    return reply.code(400).send({ error: 'Invalid episode progress' });
  }

  const entry = await Watchlist.findOne(
    getIdentityFilter(request.user._id, identity),
  );

  if (!entry) {
    return reply.code(404).send({ error: 'Entry not found' });
  }

  if (
    progress !== undefined &&
    entry.totalEpisodes > 0 &&
    progress > entry.totalEpisodes
  ) {
    return reply.code(400).send({
      error: 'Progress cannot exceed the total number of episodes',
    });
  }

  const statusChanged = status !== undefined && status !== entry.status;

  if (status !== undefined) {
    entry.status = status;
  }

  if (progress !== undefined) {
    entry.progress = progress;
  }

  await entry.save();

  if (statusChanged) {
    await recordActivity(request, entry);
  }

  return reply.send(entry);
}

export async function removeEntry(request, reply) {
  const identity = getAnimeIdentity(request.params);

  if (!identity) {
    return reply.code(400).send({ error: 'Anime ID is required' });
  }

  const entry = await Watchlist.findOneAndDelete(
    getIdentityFilter(request.user._id, identity),
  );

  if (!entry) {
    return reply.code(404).send({ error: 'Entry not found' });
  }

  await clearActivity(request, entry);

  return reply.code(204).send();
}