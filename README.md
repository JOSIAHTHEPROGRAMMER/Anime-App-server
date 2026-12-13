

# Anime-App-server



[![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![Fastify](https://img.shields.io/badge/Fastify-000000?style=flat-square&logo=fastify&logoColor=white)](https://fastify.dev)
[![MongoDB](https://img.shields.io/badge/MongoDB-47A248?style=flat-square&logo=mongodb&logoColor=white)](https://mongodb.com)
[![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel&logoColor=white)](https://vercel.com)



---

## Overview

Backend REST API for WGWAnime, an anime discovery and tracking site. It handles:

- accounts and sessions (JWT)
- the anime catalogue: search, details, characters, people, studios, seasons and genres, served through a swappable data provider
- watchlists, reviews, follows and an activity feed
- AI-powered recommendations (Groq)
- profile pictures (Cloudinary)

It deploys as a serverless function on Vercel and stores its data in MongoDB Atlas.

---

## Design notes

- **Provider independence.** Anime data comes from a provider behind a fixed contract (`services/anime/providerContract.js`). The default is [Tenrai](https://tenrai.org); Jikan is also implemented. Responses are normalized, so clients never see provider response shapes. Public routes are keyed on the MyAnimeList id (`malId`).
- **No automatic fallback.** If the selected provider fails, the API returns an error instead of quietly switching.
- **Fixed error messages.** Provider details and internal errors go to the server log. Clients only receive short, fixed messages.
- **Caching and rate-limit awareness.** Tenrai's free tier allows 120 requests a minute, shared by every visitor. The adapter spaces upstream calls (600 ms by default), identical requests are deduplicated, and results are cached in memory (30 minutes, or 6 hours for slow-changing data such as genres, characters and staff). Because the cache lives in memory, each serverless instance has its own and it resets on a cold start.

---

## API Endpoints

Everything is mounted under `/api`. `GET /` returns a health message and is exempt from rate limits.

### Auth `/api/auth`

| Method | Route            | Auth | Description                          |
| ------ | ---------------- | ---- | ------------------------------------ |
| POST   | `/register`      | -    | Create account                       |
| POST   | `/login`         | -    | Log in, returns a JWT                |
| GET    | `/me`            | JWT  | Get the current user                 |
| PATCH  | `/me`            | JWT  | Update username, bio, watchlist privacy |
| PATCH  | `/upload-avatar` | JWT  | Upload a profile picture (multipart) |

Usernames are 1 to 30 characters of letters, numbers, dots, dashes and underscores. Passwords are 8 to 72 bytes. Avatars must be JPEG, PNG or WebP (checked by file contents) and at most 5 MB.

### Anime catalogue `/api`

| Method | Route                                    | Auth | Description                              |
| ------ | ---------------------------------------- | ---- | ---------------------------------------- |
| GET    | `/seasons/now`                           | -    | Currently airing                         |
| GET    | `/seasons/upcoming`                      | -    | Upcoming season                          |
| GET    | `/seasons/:year/:season`                 | -    | A past season                            |
| GET    | `/anime`                                 | -    | Search and filter (see below)            |
| GET    | `/anime/:malId`                          | -    | Anime details                            |
| GET    | `/anime/:malId/recommendations`          | -    | Community recommendations                |
| GET    | `/anime/:malId/characters`               | -    | Characters and voice actors              |
| GET    | `/anime/:malId/staff`                    | -    | Staff                                    |
| GET    | `/anime/:malId/relations`                | -    | Related anime and manga                  |
| GET    | `/characters`, `/characters/:id`         | -    | Character search and profile             |
| GET    | `/people`, `/people/:id`                 | -    | People search and profile                |
| GET    | `/producers`, `/producers/:id`           | -    | Studio and producer search and profile   |
| GET    | `/genres/anime`                          | -    | Genres, themes and demographics          |
| GET    | `/top/anime`                             | -    | Top lists (`filter`, `page`)             |
| GET    | `/random/anime`                          | -    | A random anime (never cached)            |

`/anime` accepts `q`, `genres`, `type`, `status`, `min_score`, `season` with `season_year`, `start_date`, `end_date`, `producers`, `order_by`, `sort`, `page` and `limit`. Genres, themes and demographics share one id space, so a theme such as Isekai is filtered through `genres`. The directory endpoints accept only an allowlist of parameters (`q`, `letter`, `page`, `limit`, `order_by`, `sort`, `min_favorites`, and for people `credit` and `voice_language`). Anything else is dropped.

### Watchlist `/api/watchlist`

| Method | Route     | Auth | Description               |
| ------ | --------- | ---- | ------------------------- |
| GET    | `/`       | JWT  | Get the full watchlist    |
| GET    | `/:malId` | JWT  | Get a single entry        |
| POST   | `/`       | JWT  | Add or update an entry    |
| PATCH  | `/:malId` | JWT  | Update status or progress |
| DELETE | `/:malId` | JWT  | Remove an entry           |

Progress and total episodes are whole numbers up to 20,000, and progress cannot exceed a known total. Changing a status replaces your earlier status entry for that anime in the activity feed, and removing the anime clears it.

### Reviews `/api/reviews`

| Method | Route               | Auth | Description                                     |
| ------ | ------------------- | ---- | ----------------------------------------------- |
| GET    | `/anime/:malId`     | -    | Reviews for an anime (20 a page) and a summary  |
| GET    | `/user/:username`   | -    | A user's reviews                                |
| POST   | `/`                 | JWT  | Create or update your review                    |
| DELETE | `/anime/:malId`     | JWT  | Delete your review                              |
| POST   | `/:reviewId/like`   | JWT  | Toggle a like (not on your own review)          |

A review takes a `malId`, a `rating` from 1 to 10 and a `body` of up to 5,000 characters. The server looks the anime up itself and stores its title and image, so those are never taken from the request.

### Social `/api/social`

| Method | Route                      | Auth | Description                                   |
| ------ | -------------------------- | ---- | --------------------------------------------- |
| GET    | `/feed`                    | JWT  | Activity from people you follow (20 a page)   |
| GET    | `/users`                   | -    | Search users by name                          |
| GET    | `/users/:username`         | -    | Public profile                                |
| GET    | `/users/:userId/followers` | -    | Followers (50 a page, `?page=`, `hasMore`)    |
| GET    | `/users/:userId/following` | -    | Following (50 a page, `?page=`, `hasMore`)    |
| POST   | `/follow/:userId`          | JWT  | Follow a user                                 |
| DELETE | `/follow/:userId`          | JWT  | Unfollow a user                               |

A public profile includes the watchlist and its stats only if the owner made the watchlist public, or you are the owner.

### Recommendations `/api/recommendations`

| Method | Route                      | Auth | Description                                   |
| ------ | -------------------------- | ---- | --------------------------------------------- |
| GET    | `/`                        | JWT  | AI picks from your watchlist (`?limit=1-10`)  |
| GET    | `/similar/:malId`          | JWT  | Anime similar to one anime                    |
| DELETE | `/:malId`                  | JWT  | Dismiss a pick                                |
| POST   | `/:malId/restore`          | JWT  | Undo a dismissal                              |

The AI suggests titles, and each one is matched to a real catalogue entry by a strict title matcher. Anything that can't be matched confidently is dropped. Saved and dismissed anime are never suggested. Results are cached per user for 6 hours, and regenerate when the watchlist changes (at most once a minute). A request gives up on the AI after 25 seconds.

---

## Tech Stack

![Fastify](https://img.shields.io/badge/Fastify-000000?style=for-the-badge&logo=fastify&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-47A248?style=for-the-badge&logo=mongodb&logoColor=white)
![JWT](https://img.shields.io/badge/JWT-000000?style=for-the-badge&logo=jsonwebtokens&logoColor=white)
![Groq](https://img.shields.io/badge/Groq-F55036?style=for-the-badge&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white)
![Cloudinary](https://img.shields.io/badge/Cloudinary-3448C5?style=for-the-badge&logo=cloudinary&logoColor=white)

Fastify 5, Mongoose, `@fastify/jwt`, `@fastify/multipart`, `@fastify/cors`, `@fastify/rate-limit`, bcrypt.

---

## Project Structure

```
backend/
├── server.js
├── vercel.json
├── package.json
├── .env.example
├── configs/
│   ├── ai.js                   - Groq client and ask() helper
│   ├── cloudinary.js           - Cloudinary connection
│   └── db.js                   - MongoDB connection
├── middlewares/
│   └── authMiddleware.js       - JWT verification
├── models/
│   ├── Activity.js
│   ├── Review.js
│   ├── User.js
│   └── Watchlist.js
├── controllers/
│   ├── animeController.js
│   ├── authController.js
│   ├── recommendationsController.js
│   ├── reviewController.js
│   ├── socialController.js
│   └── watchlistController.js
├── routes/
│   ├── animeRoutes.js
│   ├── authRoutes.js
│   ├── recommendationsRoutes.js
│   ├── reviewRoutes.js
│   ├── socialRoutes.js
│   └── watchlistRoutes.js
├── services/
│   ├── animeService.js         - caching, request sharing, normalization
│   └── anime/
│       ├── animeNormalizer.js  - provider data to our public shapes
│       ├── providerContract.js - what every provider must declare
│       ├── providerRegistry.js
│       ├── registerProviders.js
│       ├── titleResolver.js    - strict title matching for AI picks
│       └── providers/
│           ├── tenrai.js       - default provider
│           └── jikan.js
└── tests/
    ├── animeNormalizer.test.js
    ├── animeService.test.js
    └── titleResolver.test.js
```

---

## Getting Started

```bash
git clone https://github.com/JOSIAHTHEPROGRAMMER/Anime-App-server
cd Anime-App-server
npm install
```

Create a `.env` file (`.env.example` lists the same names):

```env
PORT=3000
MONGODB_URI=your_mongodb_atlas_uri
JWT_SECRET=your_jwt_secret
GROQ_API_KEY=your_groq_api_key
GROQ_MODEL=llama-3.3-70b-versatile

ANIME_PROVIDER=tenrai
ANIME_API_BASE=https://tenrai.org/api/v1

CLOUDINARY_CLOUD=your_cloud_name
CLOUDINARY_API_KEY=your_cloud_api_key
CLOUDINARY_API_SECRET=your_cloud_api_secret
```

```bash
npm run dev
```

The server runs at `http://localhost:3000`. Hit `GET /` to confirm it's live. The server refuses to start without `JWT_SECRET`.

### Optional settings

| Variable                    | Default | What it does                                                        |
| --------------------------- | ------- | ------------------------------------------------------------------- |
| `CORS_ORIGINS`              | any     | Comma-separated allowed origins, no trailing slash                  |
| `ANIME_API_SERVER_KEY`      | unset   | Tenrai server key. Raises the upstream rate and shortens the spacing to 250 ms |
| `ANIME_API_MIN_INTERVAL_MS` | 600     | Minimum gap between upstream provider calls                         |
| `RATE_LIMIT_MAX`            | 600     | Requests per address per minute, across the whole API               |
| `RATE_LIMIT_LOGIN_MAX`      | 30      | Login attempts per address per 15 minutes                           |
| `RATE_LIMIT_REGISTER_MAX`   | 15      | Registrations per address per hour                                  |
| `RATE_LIMIT_AVATAR_MAX`     | 10      | Avatar uploads per account per hour                                 |
| `LOGIN_MAX_FAILURES`        | 8       | Failed logins on one email before it is locked                      |
| `LOGIN_LOCK_MINUTES`        | 15      | How long that lock lasts                                            |

### Security notes

- **Per-account login lock.** After repeated failures on one email, further attempts get a 429 until the lock ends, even with the right password. Unknown emails and wrong passwords are counted and answered identically. The lock is short and per email, so someone can briefly annoy one account but can't lock everyone out.
- **All counters are in memory.** The rate limits, the login lock and the caches live inside each serverless instance. They reset on a cold start and aren't shared between instances, so treat them as speed bumps, not walls. A shared store such as Redis would be needed for hard limits.
- The JWT is sent as a bearer token. The website keeps it in an httpOnly cookie on its own server and never exposes it to browser code.

---

## Testing

```bash
npm test
```

This runs Node's built-in test runner (`node --test`) over `tests/`: the normalizer, the service's caching and request sharing, and the title matcher. No test database or network is needed.

---

## Deployment

Deploys as a serverless function on Vercel. `vercel.json` routes all traffic through `server.js`, which exports the request handler and only starts its own listener when `VERCEL` is unset.

```bash
vercel --prod
```

Set every variable from your `.env` in the Vercel project settings under Environment Variables. Set `CORS_ORIGINS` to your site's origin. MongoDB Atlas must allow connections from Vercel.

---

## Related

- WGWAnime Frontend: SvelteKit client for this API
