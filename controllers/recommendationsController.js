
import Watchlist from '../models/Watchlist.js';
import { ask } from '../configs/ai.js';
import { AnimeService } from '../services/animeService.js';

export async function getRecommendations(request, reply) {
  const watchlist = await Watchlist.find({ userId: request.user._id })
    .sort({ updatedAt: -1 })
    .limit(30);

  if (!watchlist.length) {
    return reply.send({
      data: [],
      message: 'Add some anime to your list to get recommendations.',
    });
  }

  const titles = watchlist
    .map(entry => `${entry.title} (${entry.status})`)
    .join(', ');

  const prompt = `
You are an anime recommendation engine.
The user has the following anime in their list: ${titles}.
Based on their taste, recommend 10 anime they have NOT seen.
Respond ONLY with a valid JSON array. No extra text, no markdown, no explanation.
Format: [{ "title": "...", "reason": "..." }]
  `.trim();

  try {
    const raw = await ask(prompt);
    const clean = raw.replace(/```json|```/g, '').trim();
    const data = JSON.parse(clean);

    return reply.send({ data });
  } catch {
    return reply.code(500).send({
      error: 'Failed to generate recommendations',
    });
  }
}

export async function getSimilarTo(request, reply) {
  const { malId } = request.params;

  let animeTitle = `anime with MAL ID ${malId}`;

  try {
    const result = await AnimeService.animeById(malId);
    animeTitle = result?.data?.title ?? animeTitle;
  } catch (error) {
    request.log.warn(
      { err: error, malId },
      'Could not retrieve anime title for similar recommendations',
    );
  }

  const prompt = `
You are an anime recommendation engine.
Recommend 10 anime similar to "${animeTitle}".
Respond ONLY with a valid JSON array. No extra text, no markdown.
Format: [{ "title": "...", "reason": "..." }]
  `.trim();

  try {
    const raw = await ask(prompt);
    const clean = raw.replace(/```json|```/g, '').trim();
    const data = JSON.parse(clean);

    return reply.send({ data });
  } catch {
    return reply.code(500).send({
      error: 'Failed to generate recommendations',
    });
  }
}

export async function dismissRecommendation(request, reply) {
  return reply.send({ message: 'Dismissed' });
}
