<div align="center">

# Anime-App-server

<br/>

[![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![Fastify](https://img.shields.io/badge/Fastify-000000?style=flat-square&logo=fastify&logoColor=white)](https://fastify.dev)
[![MongoDB](https://img.shields.io/badge/MongoDB-47A248?style=flat-square&logo=mongodb&logoColor=white)](https://mongodb.com)
[![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel&logoColor=white)](https://vercel.com)

</div>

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

## System design

### Architecture

The browser never talks to the API with a token. The SvelteKit server holds the session in an httpOnly cookie and calls this API on the user's behalf.

```mermaid
flowchart LR
    B["Browser"] -->|"pages, form posts"| FE["SvelteKit server<br/>Vercel"]
    B -.->|"public reads only<br/>search suggestions, random"| API
    FE -->|"REST + Bearer JWT"| API["Fastify API<br/>Vercel serverless"]

    subgraph API_INTERNALS["This repo"]
        API --> CTRL["Controllers"]
        CTRL --> SVC["AnimeService<br/>cache + request sharing"]
        CTRL --> MODELS["Mongoose models"]
        SVC --> CONTRACT["Provider contract<br/>+ registry"]
        CONTRACT --> TEN["Tenrai adapter<br/>default"]
        CONTRACT --> JIK["Jikan adapter"]
        CTRL --> AI["Groq client"]
        CTRL --> TR["Title resolver"]
        TR --> SVC
    end

    MODELS --> DB[("MongoDB Atlas")]
    CTRL --> CLD["Cloudinary<br/>avatars"]
    AI --> GROQ["Groq API"]
    TEN --> TENAPI["Tenrai API<br/>120 req/min per IP"]
    JIK --> JIKAPI["Jikan API"]
```

### Request pipeline

Plugins are registered in this order, so preflight requests are answered first and every route is rate limited.

```mermaid
flowchart TD
    R["Incoming request"] --> E["Error handler<br/>5xx become a generic message"]
    E --> C["CORS<br/>no credentials"]
    C --> RL["Rate limit<br/>per address per minute"]
    RL --> J["JWT plugin"]
    J --> M["Multipart<br/>5 MB, 1 file"]
    M --> ROUTE{"Route"}
    ROUTE -->|"public"| H["Controller"]
    ROUTE -->|"protected"| A["authenticate<br/>verify JWT, load user"]
    A --> H
    H --> OUT["JSON response<br/>fixed public error messages"]
```

### Anime data flow and caching

Identical concurrent requests share one upstream call, and results are cached in memory. Calls to the provider are spaced out to stay under its shared rate limit.

```mermaid
sequenceDiagram
    participant FE as SvelteKit server
    participant C as Controller
    participant S as AnimeService
    participant P as Tenrai adapter
    participant T as Tenrai API

    FE->>C: GET /api/anime/5114
    C->>C: validate id
    C->>S: animeById(5114)
    alt cache hit
        S-->>C: cached result
    else another identical request in flight
        S-->>C: share that request
    else miss
        S->>P: animeById(5114)
        P->>P: wait for next 600 ms slot<br/>503 if queue exceeds 10 s
        P->>T: GET /anime/5114/full
        T-->>P: provider JSON
        P-->>S: raw response
        S->>S: normalize to public shape
        S->>S: cache 30 min (6 h for slow data)
        S-->>C: normalized anime
    end
    C-->>FE: 200 JSON
```

### Recommendations

The model only suggests titles. Every suggestion is matched to a real catalogue entry, and anything unmatched is dropped.

```mermaid
sequenceDiagram
    participant FE as SvelteKit server
    participant R as Recommendations controller
    participant W as Watchlist
    participant G as Groq
    participant T as Title resolver
    participant S as AnimeService

    FE->>R: GET /api/recommendations?limit=6
    R->>W: load the user's saved anime
    alt cached for this list and under 6 h
        R->>R: reuse the AI's candidate titles
    else new or changed list
        R->>G: prompt with saved titles and statuses
        G-->>R: JSON array of titles and reasons
        R->>R: validate, dedupe, cap lengths
    end
    loop each candidate until limit reached
        R->>R: skip if saved or dismissed
        R->>T: resolveTitle(title)
        T->>S: search(title)
        S-->>T: results
        T-->>R: exact or title-plus-words match, else null
    end
    R-->>FE: data, status ok or empty-list or no-matches
```

### Data model

```mermaid
erDiagram
    USER ||--o{ WATCHLIST : "saves"
    USER ||--o{ REVIEW : "writes"
    USER ||--o{ ACTIVITY : "generates"
    USER }o--o{ USER : "follows"

    USER {
        string username
        string email
        string password "bcrypt hash"
        string avatarUrl "Cloudinary only"
        string bio
        boolean watchlistPublic
        number-array dismissedAnime "capped at 500"
    }
    WATCHLIST {
        string provider
        string providerId
        number malId
        string title
        string imageUrl
        number totalEpisodes
        number progress
        string status
    }
    REVIEW {
        string provider
        string providerId
        number malId
        string animeTitle
        string imageUrl
        number rating "1 to 10"
        string body "max 5000"
    }
    ACTIVITY {
        string action
        string provider
        string providerId
        number malId
        string animeTitle
        string imageUrl
    }
```

Anime are identified by `provider` plus `providerId` in the database. Public routes use the MyAnimeList id (`malId`) and never expose provider details.

### Login protection

```mermaid
flowchart TD
    L["POST /auth/login"] --> V{"email and password<br/>valid strings?"}
    V -->|"no"| E400["400"]
    V -->|"yes"| K{"email locked?<br/>in-memory map"}
    K -->|"yes"| E429["429 before any<br/>database or bcrypt work"]
    K -->|"no"| U["find user"]
    U --> CMP["bcrypt compare<br/>dummy hash if no user<br/>so timing matches"]
    CMP --> OK{"match?"}
    OK -->|"no"| F["count a failure<br/>lock at the limit"] --> E401["401 Invalid credentials"]
    OK -->|"yes"| CL["clear the counter"] --> T["200 with JWT"]
```

---

## Design notes

- **Provider independence.** Anime data comes from a provider behind a fixed contract (`services/anime/providerContract.js`). The default is [Tenrai](https://tenrai.org). Jikan is also implemented. Every provider must declare every operation in `capabilities` or startup throws. Responses are normalized, so clients never see provider response shapes. Public routes are keyed on the MyAnimeList id.
- **No automatic fallback.** If the selected provider fails, the API returns an error and does not switch quietly.
- **Fixed error messages.** Provider details and internal errors go to the server log. Clients only receive short, fixed messages.
- **Caching and rate-limit awareness.** Tenrai's free tier allows 120 requests a minute and 4 a second per IP, shared by every visitor. The adapter spaces upstream calls (600 ms by default, 250 ms with a server key), identical requests are deduplicated, and results are cached for 30 minutes (6 hours for slow-changing data such as genres, characters, staff and relations). `random` is never cached.
- **Never trust the client for stored content.** A watchlist entry's title, image and episode count, and a review's anime title and image, are looked up server-side.

---

## API Endpoints

Everything is mounted under `/api`. `GET /` returns a health message and is exempt from rate limits.

### Auth `/api/auth`

| Method | Route            | Auth | Description                             |
| ------ | ---------------- | ---- | --------------------------------------- |
| POST   | `/register`      | -    | Create account                          |
| POST   | `/login`         | -    | Log in, returns a JWT                   |
| GET    | `/me`            | JWT  | Get the current user                    |
| PATCH  | `/me`            | JWT  | Update username, bio, watchlist privacy |
| POST   | `/upload-avatar` | JWT  | Upload a profile picture (multipart)    |

Usernames are 1 to 30 characters of letters, numbers, dots, dashes and underscores. Passwords are 8 to 72 bytes. Bios are at most 300 characters. Avatars must be JPEG, PNG or WebP (checked by file contents, not the reported type) and at most 5 MB.

### Anime catalogue `/api`

| Method | Route                            | Auth | Description                            |
| ------ | -------------------------------- | ---- | -------------------------------------- |
| GET    | `/seasons/now`                   | -    | Currently airing                       |
| GET    | `/seasons/upcoming`              | -    | Upcoming season                        |
| GET    | `/seasons/:year/:season`         | -    | A past season                          |
| GET    | `/anime`                         | -    | Search and filter (see below)          |
| GET    | `/anime/:malId`                  | -    | Anime details (`/full` is an alias)    |
| GET    | `/anime/:malId/recommendations`  | -    | Community recommendations              |
| GET    | `/anime/:malId/characters`       | -    | Characters and voice actors            |
| GET    | `/anime/:malId/staff`            | -    | Staff                                  |
| GET    | `/anime/:malId/relations`        | -    | Related anime and manga                |
| GET    | `/characters`, `/characters/:id` | -    | Character search and profile           |
| GET    | `/people`, `/people/:id`         | -    | People search and profile              |
| GET    | `/producers`, `/producers/:id`   | -    | Studio and producer search and profile |
| GET    | `/genres/anime`                  | -    | Genres, themes and demographics        |
| GET    | `/top/anime`                     | -    | Top lists (`filter`, `page`)           |
| GET    | `/random/anime`                  | -    | A random anime (never cached)          |

`/anime` accepts `q`, `genres`, `type`, `status`, `min_score`, `season` with `season_year`, `start_date`, `end_date`, `producers`, `order_by`, `sort`, `page` and `limit`. Genres, themes and demographics share one id space, so a theme such as Isekai is filtered through `genres`, and several ids combine as AND.

The directory endpoints (`/characters`, `/people`, `/producers`) forward only an allowlist of parameters: `q`, `letter`, `page`, `limit`, `order_by`, `sort`, `sfw`, plus `min_favorites` for characters and people, and `credit` and `voice_language` for people. Anything else is dropped.

### Watchlist `/api/watchlist`

| Method | Route     | Auth | Description               |
| ------ | --------- | ---- | ------------------------- |
| GET    | `/`       | JWT  | Get the full watchlist    |
| GET    | `/:malId` | JWT  | Get a single entry        |
| POST   | `/`       | JWT  | Add or update an entry    |
| PATCH  | `/:malId` | JWT  | Update status or progress |
| DELETE | `/:malId` | JWT  | Remove an entry           |

Each of the single-entry routes also has a `/:provider/:providerId` form. Progress and total episodes are whole numbers up to 20,000, and progress cannot exceed a known total. Changing a status replaces your earlier status entry for that anime in the activity feed, and removing the anime clears it.

### Reviews `/api/reviews`

| Method | Route                | Auth | Description                                    |
| ------ | -------------------- | ---- | ---------------------------------------------- |
| GET    | `/anime/:malId`      | -    | Reviews for an anime (20 a page) and a summary |
| GET    | `/anime/:malId/mine` | JWT  | Your review for an anime                       |
| GET    | `/user/:username`    | -    | A user's reviews                               |
| POST   | `/`                  | JWT  | Create or update your review                   |
| DELETE | `/anime/:malId`      | JWT  | Delete your review                             |
| POST   | `/:reviewId/like`    | JWT  | Toggle a like (not on your own review)         |

A review takes a `malId`, a `rating` from 1 to 10 and a `body` of up to 5,000 characters. The server looks the anime up itself and stores its title and image, so those are never taken from the request. Only new reviews post to the activity feed.

### Social `/api/social`

| Method | Route                      | Auth | Description                                 |
| ------ | -------------------------- | ---- | ------------------------------------------- |
| GET    | `/feed`                    | JWT  | Activity from people you follow (20 a page) |
| GET    | `/users`                   | -    | Search users by name                        |
| GET    | `/users/:username`         | -    | Public profile                              |
| GET    | `/users/:userId/followers` | -    | Followers (50 a page, `?page=`, `hasMore`)  |
| GET    | `/users/:userId/following` | -    | Following (50 a page, `?page=`, `hasMore`)  |
| POST   | `/follow/:userId`          | JWT  | Follow a user                               |
| DELETE | `/follow/:userId`          | JWT  | Unfollow a user                             |

A public profile includes the watchlist and its stats only if the owner made the watchlist public, or you are the owner. The feed shows other people's activity only.

### Recommendations `/api/recommendations`

| Method | Route             | Auth | Description                                  |
| ------ | ----------------- | ---- | -------------------------------------------- |
| GET    | `/`               | JWT  | AI picks from your watchlist (`?limit=1-10`) |
| GET    | `/similar/:malId` | JWT  | Anime similar to one anime                   |
| DELETE | `/:malId`         | JWT  | Dismiss a pick                               |
| POST   | `/:malId/restore` | JWT  | Undo a dismissal                             |

Saved and dismissed anime are never suggested. Personal picks are cached per user for 6 hours and regenerate when the watchlist changes (at most once a minute). Dismissals are applied after the cache, so they take effect immediately without a new AI call. A request gives up on the AI after 25 seconds. "Similar to" results are cached for 24 hours and are not affected by dismissals.

---

## Tech Stack

![Fastify](https://img.shields.io/badge/Fastify-000000?style=for-the-badge&logo=fastify&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-47A248?style=for-the-badge&logo=mongodb&logoColor=white)
![JWT](https://img.shields.io/badge/JWT-000000?style=for-the-badge&logo=jsonwebtokens&logoColor=white)
![Groq](https://img.shields.io/badge/Groq-F55036?style=for-the-badge&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white)
![Cloudinary](https://img.shields.io/badge/Cloudinary-3448C5?style=for-the-badge&logo=cloudinary&logoColor=white)

Fastify 5, Mongoose, `@fastify/jwt`, `@fastify/multipart`, `@fastify/cors`, `@fastify/rate-limit`, bcrypt, groq-sdk.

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

The server runs at `http://localhost:3000`. Hit `GET /` to confirm it's live. The server refuses to start without `JWT_SECRET`. `GROQ_MODEL` is required: there is no built-in fallback, so recommendations fail if it is missing.

### Optional settings

| Variable                    | Default | What it does                                                                   |
| --------------------------- | ------- | ------------------------------------------------------------------------------ |
| `CORS_ORIGINS`              | any     | Comma-separated allowed origins, no trailing slash                             |
| `ANIME_API_SERVER_KEY`      | unset   | Tenrai server key. Raises the upstream rate and shortens the spacing to 250 ms |
| `ANIME_API_MIN_INTERVAL_MS` | 600     | Minimum gap between upstream provider calls                                    |
| `RATE_LIMIT_MAX`            | 600     | Requests per address per minute, across the whole API                          |
| `RATE_LIMIT_LOGIN_MAX`      | 30      | Login attempts per address per 15 minutes                                      |
| `RATE_LIMIT_REGISTER_MAX`   | 15      | Registrations per address per hour                                             |
| `RATE_LIMIT_AVATAR_MAX`     | 10      | Avatar uploads per account per hour                                            |
| `LOGIN_MAX_FAILURES`        | 8       | Failed logins on one email before it is locked                                 |
| `LOGIN_LOCK_MINUTES`        | 15      | How long that lock lasts                                                       |

### Security notes

- **Per-account login lock.** After repeated failures on one email, further attempts get a 429 until the lock ends, even with the right password. Unknown emails and wrong passwords are counted and answered identically, and a dummy hash equalizes timing. The lock is short and per email, so someone can briefly annoy one account but can't lock everyone out.
- **All counters are in memory.** The rate limits, the login lock and the caches live inside each serverless instance. They reset on a cold start and aren't shared between instances, so treat them as speed bumps, not walls. A shared store such as Redis would be needed for hard limits.
- The JWT is sent as a bearer token and lasts 7 days. The website keeps it in an httpOnly cookie on its own server and never exposes it to browser code.
- CORS allows no credentials. Set `CORS_ORIGINS` in production.

---

## Deployment

The backend is deployed to [Vercel](https://vercel.com) as a serverless function. Every incoming request is routed through `server.js`, which exports the Fastify request handler for Vercel.

### 1. Prepare the repository

Before deploying, make sure the following files are committed to your GitHub repository:

- `server.js`
- `vercel.json`
- `package.json`
- `.env.example`

Your `.env` file must **never** be committed. It contains private credentials and should remain local.

Verify that the project builds and tests pass locally:

```bash
npm install
npm test
```

### 2. Configure MongoDB Atlas

The API uses MongoDB Atlas for persistent storage.

1. Visit [MongoDB Atlas](https://www.mongodb.com/atlas) and sign in.
2. Select the cluster used by the application.
3. Navigate to **Database Access**.
4. Create a database user with a username and password.
5. Navigate to **Network Access**.
6. Add an IP access rule that allows connections from your deployment environment.

For Vercel deployments, serverless functions do not have a fixed outbound IP by default. You may need to allow access from all IP addresses (`0.0.0.0/0`) unless using a Vercel networking solution that provides static outbound IPs.

Use a strong database password and restrict database permissions to the minimum required.

7. Navigate to **Database → Connect → Drivers**.
8. Copy the MongoDB connection string.

It should resemble:

```env
mongodb+srv://<username>:<password>@<cluster>.mongodb.net/<database>
```

Replace the placeholders with your database credentials. URL-encode special characters in the password.

### 3. Import the project into Vercel

1. Visit [Vercel Dashboard](https://vercel.com/dashboard).
2. Select **Add New → Project**.
3. Connect your GitHub account if it is not already connected.
4. Find and import `Anime-App-server`.
5. Configure the project settings:

| Setting          | Value         |
| ---------------- | ------------- |
| Framework Preset | Other         |
| Root Directory   | `./`          |
| Build Command    | Leave empty   |
| Output Directory | Leave empty   |
| Install Command  | `npm install` |

The backend does not require a frontend build command. Vercel executes the serverless function through the configured routing rules.

### 4. Configure environment variables

Before deploying, open **Project Settings → Environment Variables**.

Add the following variables:

| Variable                | Description                                     |
| ----------------------- | ----------------------------------------------- |
| `MONGODB_URI`           | MongoDB Atlas connection string                 |
| `JWT_SECRET`            | Long, randomly generated signing secret         |
| `GROQ_API_KEY`          | Groq API key                                    |
| `GROQ_MODEL`            | Model identifier supported by your Groq account |
| `ANIME_PROVIDER`        | Selected anime data provider                    |
| `ANIME_API_BASE`        | Provider API base URL                           |
| `CLOUDINARY_CLOUD`      | Cloudinary cloud name                           |
| `CLOUDINARY_API_KEY`    | Cloudinary API key                              |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret                           |
| `CORS_ORIGINS`          | Allowed website origins                         |

Recommended production values:

```env
ANIME_PROVIDER=tenrai
ANIME_API_BASE=https://tenrai.org/api/v1
CORS_ORIGINS=https://your-frontend-domain.vercel.app
```

Generate a strong JWT secret locally rather than reusing a password:

```bash
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

**Important:**

- Select Production, Preview, and Development environments as appropriate for each variable.
- Do not include quotation marks around values unless they are part of the actual value.
- Do not add `.env` to the Vercel project.
- Keep API keys and database credentials out of GitHub.
- Ensure `CORS_ORIGINS` contains the exact frontend origin, without a trailing slash.

### 5. Configure the Vercel deployment

The repository includes a `vercel.json` file that directs incoming requests to the Fastify application.

The configuration should resemble:

```json
{
  "version": 2,
  "builds": [
    {
      "src": "server.js",
      "use": "@vercel/node"
    }
  ],
  "routes": [
    {
      "src": "/(.*)",
      "dest": "server.js"
    }
  ]
}
```

This configuration:

- Uses Vercel's Node.js runtime.
- Routes API requests through `server.js`.
- Allows Fastify to handle routing, plugins, middleware and controllers.
- Avoids deploying individual API routes as separate functions.

Make sure the configuration matches the actual entry point and deployment setup in the repository.

### 6. Deploy the backend

Once the environment variables and project settings are configured:

1. Return to the Vercel project overview.
2. Select **Deploy**.
3. Wait for the build and deployment process to finish.
4. Open the generated deployment URL.

You can also deploy from the command line:

```bash
npm install -g vercel
vercel login
vercel link
vercel --prod
```

The first CLI deployment may ask you to select a team and link the local directory to your Vercel project.

For subsequent deployments, pushing changes to the connected GitHub repository automatically triggers a new deployment.

### 7. Verify the deployment

After deployment, test the API using its generated Vercel URL.

Replace `your-backend.vercel.app` with the actual deployment domain.

**Health check**

```http
GET https://your-backend.vercel.app/
```

Expected result: a successful response confirming that the API is running.

**Anime catalogue**

```http
GET https://your-backend.vercel.app/api/anime
```

**Current season**

```http
GET https://your-backend.vercel.app/api/seasons/now
```

**Authentication**

```http
POST https://your-backend.vercel.app/api/auth/register
```

Test registration and login using a valid JSON request body.

Also verify that protected endpoints reject requests without a valid JWT.

### 8. Configure the frontend

Once the backend is deployed, configure the SvelteKit frontend to use its production URL.

Set the appropriate backend environment variable in the frontend's Vercel project:

```env
API_BASE_URL=https://your-backend.vercel.app/api
```

Use the actual variable name expected by the frontend implementation.

The SvelteKit server should make authenticated requests to the backend using the JWT stored in its httpOnly session cookie.

The browser should not receive the JWT or communicate directly with protected backend endpoints.

Make sure the frontend's origin is included in the backend's `CORS_ORIGINS` configuration wherever browser-originated requests are required.

### 9. Troubleshooting

| Problem                           | Possible cause                                    | What to check                             |
| --------------------------------- | ------------------------------------------------- | ----------------------------------------- |
| 500 Internal Server Error         | Missing environment variable or runtime exception | Vercel Runtime Logs                       |
| MongoDB connection failure        | Incorrect URI or network access restriction       | Atlas Network Access and credentials      |
| JWT errors                        | Missing or inconsistent secret                    | `JWT_SECRET`                              |
| AI recommendations fail           | Invalid API key or unsupported model              | Groq credentials and `GROQ_MODEL`         |
| Anime requests fail               | Provider unavailable or rate limited              | Provider configuration and Runtime Logs   |
| CORS errors                       | Frontend origin not allowed                       | `CORS_ORIGINS`                            |
| 404 responses                     | Incorrect routing configuration                   | `vercel.json` and `server.js`             |
| Works locally but fails on Vercel | Environment or serverless runtime differences     | Production environment variables and logs |

**Viewing deployment logs**

1. Open the project in Vercel.
2. Navigate to **Deployments**.
3. Select the latest deployment.
4. Open **Functions** or **Runtime Logs**.
5. Inspect the request logs and error stack traces.

The application uses generic public error messages, so internal errors should be investigated through server-side logs rather than exposed to clients.

### Deployment architecture

```mermaid
flowchart TD
    GH["GitHub Repository"] -->|"Push changes"| V["Vercel Deployment"]
    V --> BUILD["Install dependencies"]
    BUILD --> FUNC["Fastify Serverless Function"]
    FUNC --> DB[("MongoDB Atlas")]
    FUNC --> AI["Groq API"]
    FUNC --> CL["Cloudinary"]
    FUNC --> AP["Anime Data Provider"]
    CLIENT["SvelteKit Frontend"] -->|"REST + Bearer JWT"| FUNC
```

### Production considerations

- Vercel serverless instances are temporary. In-memory caches, rate-limit counters and login locks are not shared between instances and can reset between invocations.
- MongoDB connections should be reused across invocations where possible.
- Avoid relying on local filesystem persistence.
- Monitor upstream provider rate limits, particularly when multiple serverless instances are active.
- Use Vercel's deployment logs to investigate runtime errors.
- Keep production credentials in Vercel environment variables.
- Consider a shared Redis-backed store if globally consistent rate limiting or caching becomes necessary.

---

## Related

- [WGWAnime Frontend](https://github.com/JOSIAHTHEPROGRAMMER/Anime-App): SvelteKit client for this API
