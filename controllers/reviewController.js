import Review from '../models/Review.js';
import Activity from '../models/Activity.js';
import User from '../models/User.js';
import { AnimeService } from '../services/animeService.js';

const PAGE_SIZE = 20;
const MAX_PAGE = 500;
const MAX_BODY_LENGTH = 5000;
const MAX_IMAGE_URL_LENGTH = 500;
const MAX_TITLE_LENGTH = 300;
const MAX_USERNAME_LENGTH = 100;

/**
 * Identity for reads and deletes, from the URL. Writes don't use this: they
 * take the identity from the looked-up anime instead.
 */
function getAnimeIdentity(params = {}) {
  const provider = String(
    params.provider ?? process.env.ANIME_PROVIDER ?? 'tenrai',
  ).trim().toLowerCase();

  const rawProviderId = params.providerId ?? params.malId;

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

  return { provider, providerId };
}

function getIdentityFilter(identity) {
  return {
    provider: identity.provider,
    providerId: identity.providerId,
  };
}

function parseMalId(value) {
  const number = typeof value === 'string' && /^\d{1,9}$/.test(value)
    ? Number(value)
    : value;

  return Number.isSafeInteger(number) && number >= 1 && number <= 999999999
    ? number
    : null;
}

function parsePage(value) {
  if (value === undefined) {
    return 1;
  }

  const page = Number(value);

  return Number.isInteger(page) && page >= 1 && page <= MAX_PAGE ? page : null;
}

// Strict on purpose: Mongoose's own check also accepts any 12-character string.
function isReviewId(value) {
  return typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
}

function safeImageUrl(url) {
  return typeof url === 'string'
    && url.startsWith('https://')
    && url.length <= MAX_IMAGE_URL_LENGTH
    ? url
    : '';
}

/**
 * Public routes still answer differently for a signed-in viewer. This returns
 * the viewer's id, or null for a visitor or an invalid token.
 */
async function getViewerId(request) {
  try {
    await request.jwtVerify();

    return String(request.user.id);
  } catch {
    return null;
  }
}

function likedBy(review, viewerId) {
  return viewerId !== null
    && (review.likes ?? []).some((id) => id.toString() === viewerId);
}

/**
 * Expects `userId` to be populated with username and avatarUrl. The raw likes
 * array is never exposed, only its size and whether the viewer is in it.
 */
function toPublicReview(review, viewerId) {
  return {
    _id: review._id,
    rating: review.rating,
    body: review.body,
    likes: (review.likes ?? []).length,
    likedByMe: likedBy(review, viewerId),
    user: {
      username: review.userId.username,
      avatarUrl: review.userId.avatarUrl,
    },
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
}

/**
 * The shape used on a profile: the reviewer is already known, so the anime is
 * what identifies each review. Reviews written before titles were stored have
 * empty `animeTitle` and `imageUrl` until they are next edited.
 */
function toProfileReview(review, viewerId) {
  return {
    _id: review._id,
    malId: review.malId ?? null,
    animeTitle: review.animeTitle || '',
    imageUrl: review.imageUrl || '',
    rating: review.rating,
    body: review.body,
    likes: (review.likes ?? []).length,
    likedByMe: likedBy(review, viewerId),
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
}

export async function getReviewsForAnime(request, reply) {
  const identity = getAnimeIdentity(request.params);

  if (!identity) {
    return reply.code(400).send({ error: 'Anime ID is required' });
  }

  const page = parsePage(request.query.page);

  if (page === null) {
    return reply.code(400).send({ error: 'Invalid page number' });
  }

  const viewerId = await getViewerId(request);
  const filter = getIdentityFilter(identity);

  const [summaryRows, rows, mine] = await Promise.all([
    Review.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          average: { $avg: '$rating' },
        },
      },
    ]),
    // The viewer's own review is returned separately as `mine`.
    Review.find({
      ...filter,
      ...(viewerId && { userId: { $ne: viewerId } }),
    })
      .populate('userId', 'username avatarUrl')
      .sort({ createdAt: -1 })
      .skip((page - 1) * PAGE_SIZE)
      // One extra row tells us whether there is another page.
      .limit(PAGE_SIZE + 1),
    viewerId
      ? Review.findOne({ ...filter, userId: viewerId })
        .populate('userId', 'username avatarUrl')
      : null,
  ]);

  const summary = summaryRows[0]
    ? {
      count: summaryRows[0].count,
      average: Math.round(summaryRows[0].average * 10) / 10,
    }
    : { count: 0, average: null };

  return reply.send({
    data: rows
      .slice(0, PAGE_SIZE)
      .filter((review) => review.userId)
      .map((review) => toPublicReview(review, viewerId)),
    mine: mine?.userId ? toPublicReview(mine, viewerId) : null,
    summary,
    page,
    hasMore: rows.length > PAGE_SIZE,
  });
}

export async function getReviewsByUser(request, reply) {
  const { username } = request.params;

  if (
    typeof username !== 'string'
    || !username
    || username.length > MAX_USERNAME_LENGTH
  ) {
    return reply.code(404).send({ error: 'User not found' });
  }

  const page = parsePage(request.query.page);

  if (page === null) {
    return reply.code(400).send({ error: 'Invalid page number' });
  }

  const user = await User.findOne({ username }).select('_id');

  if (!user) {
    return reply.code(404).send({ error: 'User not found' });
  }

  const viewerId = await getViewerId(request);

  const rows = await Review.find({ userId: user._id })
    .sort({ createdAt: -1 })
    .skip((page - 1) * PAGE_SIZE)
    // One extra row tells us whether there is another page.
    .limit(PAGE_SIZE + 1);

  return reply.send({
    data: rows
      .slice(0, PAGE_SIZE)
      .map((review) => toProfileReview(review, viewerId)),
    page,
    hasMore: rows.length > PAGE_SIZE,
  });
}

export async function getMyReview(request, reply) {
  const identity = getAnimeIdentity(request.params);

  if (!identity) {
    return reply.code(400).send({ error: 'Anime ID is required' });
  }

  const review = await Review.findOne({
    ...getIdentityFilter(identity),
    userId: request.user._id,
  }).populate('userId', 'username avatarUrl');

  if (!review?.userId) {
    return reply.code(404).send({ error: 'Review not found' });
  }

  return reply.send(toPublicReview(review, String(request.user._id)));
}

export async function upsertReview(request, reply) {
  const { malId: rawMalId, rating, body } = request.body ?? {};
  const malId = parseMalId(rawMalId);

  if (malId === null) {
    return reply.code(400).send({ error: 'Anime ID is required' });
  }

  if (!Number.isInteger(rating) || rating < 1 || rating > 10) {
    return reply.code(400).send({
      error: 'Rating must be an integer between 1 and 10',
    });
  }

  if (typeof body !== 'string' || !body.trim()) {
    return reply.code(400).send({ error: 'Review body is required' });
  }

  const text = body.trim();

  if (text.length > MAX_BODY_LENGTH) {
    return reply.code(400).send({
      error: `Review must be ${MAX_BODY_LENGTH} characters or fewer`,
    });
  }

  // Identity, title and image come from our own data, never from the client.
  let anime;

  try {
    anime = (await AnimeService.animeById(String(malId)))?.data;
  } catch (error) {
    if (error.status === 404) {
      return reply.code(404).send({ error: 'Anime not found' });
    }

    request.log.error({ err: error, malId }, 'Could not look up anime for review');

    return reply.code(502).send({
      error: 'Could not verify this anime right now',
    });
  }

  if (!anime) {
    return reply.code(502).send({
      error: 'Could not verify this anime right now',
    });
  }

  const resolvedMalId = anime.externalIds?.malId ?? malId;
  const animeTitle = (
    anime.titles.english || anime.titles.default || 'Untitled anime'
  ).slice(0, MAX_TITLE_LENGTH);
  const imageUrl = safeImageUrl(anime.images?.large ?? anime.images?.image);

  const filter = {
    userId: request.user._id,
    provider: anime.provider,
    providerId: anime.providerId,
  };

  const existing = await Review.findOne(filter).select('_id');

  let review;

  try {
    // The title and poster are refreshed on every save, which also fills them
    // in for reviews written before they were stored.
    review = await Review.findOneAndUpdate(
      filter,
      {
        rating,
        body: text,
        malId: resolvedMalId,
        animeTitle,
        imageUrl,
      },
      {
        upsert: true,
        new: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      },
    );
  } catch (error) {
    // Two requests created the first review at the same moment.
    if (error?.code === 11000) {
      return reply.code(409).send({ error: 'Please try again' });
    }

    throw error;
  }

  // Only a new review is news. Editing one doesn't re-post it to the feed.
  if (!existing) {
    try {
      await Activity.create({
        userId: request.user._id,
        action: 'reviewed',
        provider: anime.provider,
        providerId: anime.providerId,
        malId: resolvedMalId,
        animeTitle,
        imageUrl,
      });
    } catch (error) {
      // The review is saved, so a feed hiccup must not fail the request.
      request.log.warn({ err: error }, 'Could not record review activity');
    }
  }

  return reply.code(existing ? 200 : 201).send({
    _id: review._id,
    rating: review.rating,
    body: review.body,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  });
}

export async function removeReview(request, reply) {
  const identity = getAnimeIdentity(request.params);

  if (!identity) {
    return reply.code(400).send({ error: 'Anime ID is required' });
  }

  const review = await Review.findOneAndDelete({
    ...getIdentityFilter(identity),
    userId: request.user._id,
  });

  if (!review) {
    return reply.code(404).send({ error: 'Review not found' });
  }

  // A deleted review shouldn't linger in followers' feeds.
  try {
    await Activity.deleteMany({
      userId: request.user._id,
      provider: review.provider,
      providerId: review.providerId,
      action: 'reviewed',
    });
  } catch (error) {
    // The review is gone, so a feed hiccup must not fail the request.
    request.log.warn({ err: error }, 'Could not remove review activity');
  }

  return reply.code(204).send();
}

export async function toggleLike(request, reply) {
  const { reviewId } = request.params;
  const userId = request.user._id;

  if (!isReviewId(reviewId)) {
    return reply.code(400).send({ error: 'Invalid review ID' });
  }

  const review = await Review.findById(reviewId).select('userId likes');

  if (!review) {
    return reply.code(404).send({ error: 'Review not found' });
  }

  if (review.userId.equals(userId)) {
    return reply.code(400).send({ error: 'You cannot like your own review' });
  }

  const liked = review.likes.some((id) => id.equals(userId));

  const updated = await Review.findByIdAndUpdate(
    reviewId,
    liked
      ? { $pull: { likes: userId } }
      : { $addToSet: { likes: userId } },
    { new: true },
  ).select('likes');

  if (!updated) {
    return reply.code(404).send({ error: 'Review not found' });
  }

  return reply.send({
    likes: updated.likes.length,
    liked: !liked,
  });
}