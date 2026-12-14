# NovaChat — AI Chatbot (Phase 2.1 — Guest Chat Experience & Authentication Popup)

A modular, full-stack AI chatbot application built with Next.js (App Router, JavaScript), **MongoDB / Mongoose**, anonymous guest sessions with configurable quota enforcement, opaque database-backed user authentication, and **Groq** (`https://api.groq.com/openai/v1`) using **`openai/gpt-oss-20b`** (`GPT-OSS 20B`) via the OpenAI-compatible Node.js SDK and the **Responses API**.

## Technology Stack

- **Framework:** Next.js 15 (App Router, JavaScript)
- **Database & ODM:** MongoDB + Mongoose
- **Authentication & Guest Sessions:** `bcryptjs` password hashing, Node.js `crypto` opaque tokens (`SHA-256` stored), HTTP-only cookies
- **UI & Styling:** Tailwind CSS, Shadcn-style Radix UI primitives, Lucide React icons
- **State Management:** Zustand (dual-mode `guest` and `authenticated` state synced with MongoDB APIs)
- **AI Provider & Model:** Groq API (`https://api.groq.com/openai/v1`), `openai/gpt-oss-20b` (`GPT-OSS 20B`, `AI_REASONING_EFFORT=low`)
- **Validation:** Zod
- **Markdown & Code Highlighting:** `react-markdown`, `remark-gfm`, `rehype-highlight`, `highlight.js`
- **Testing & Linting:** Vitest, React Testing Library, `mongodb-memory-server`, ESLint (`eslint-config-next`)

## Installation

1. Install dependencies:

```bash
npm install
```

2. Create a local environment file from `.env.example`:

```bash
cp .env.example .env.local
```

3. Configure environment variables in `.env.local`:

```env
# Guest Chat Configuration
GUEST_CHAT_ENABLED=true
GUEST_MAX_REQUESTS=2
GUEST_SESSION_TTL_HOURS=24
GUEST_MAX_MESSAGE_LENGTH=2000
GUEST_MAX_OUTPUT_TOKENS=1024

# Authentication Configuration
AUTH_SESSION_TTL_DAYS=7
BCRYPT_SALT_ROUNDS=12

# MongoDB Configuration (Atlas mongodb+srv:// or local mongodb://)
MONGODB_URI=mongodb://127.0.0.1:27017/novachat

# Groq Configuration
GROQ_API_KEY=your_groq_api_key_here
GROQ_MODEL=openai/gpt-oss-20b

AI_MAX_OUTPUT_TOKENS=2048
AI_CONTEXT_TOKEN_BUDGET=6000
AI_REASONING_EFFORT=low
```

> **Security Note:** Never expose `MONGODB_URI` or `GROQ_API_KEY` via `NEXT_PUBLIC_` variables or client components.

## Local Development Commands

```bash
# Start development server (http://localhost:3000)
npm run dev

# Run ESLint checks
npm run lint

# Run automated tests (uses isolated MongoMemoryServer & mocked Groq streams)
npm test

# Build for production
npm run build

# Start production server
npm start
```

## Key Features (Phase 2.1)

- **Guest-First Public Root Route (`/`):** Unauthenticated visitors can start chatting immediately without logging in.
- **Configurable Guest Quota (`GUEST_MAX_REQUESTS=2`):** Atomic server-side quota reservation, HTTP-only guest session cookies (`SHA-256` hashed in MongoDB), and full conversation context retention across guest turns and tab refreshes.
- **Post-Quota Authentication Popup (`AuthModal`):** Appears automatically after the second completed response finishes rendering, defaults to Login with seamless Signup switching inside the same modal, and keeps the guest conversation visible behind it.
- **Guest-to-User Conversation Migration:** After authentication, users can save their active guest conversation (IDs, order, title, and metadata preserved) into their MongoDB account with one click or opt out cleanly.
- **Full Phase 2 Authenticated Features:** Persistent conversations, pin/archive/rename/delete, debounced search, date grouping, edit & regenerate, and user profile/theme preferences.

## Documentation

- [Architecture Overview](docs/ARCHITECTURE.md)
- [Guest Chat Architecture](docs/GUEST_CHAT.md)
- [API Reference](docs/API.md)
- [Database Design](docs/DATABASE.md)
- [Authentication Guide](docs/AUTHENTICATION.md)
- [Security Architecture](docs/SECURITY.md)
- [Phase 2 Report](docs/PHASE_2.md)
- [Phase 2.1 Report](docs/PHASE_2_1.md)

## Current Limitations

- **Cross-Browser / Multi-Device Guest Abuse:** Cookie-based guest sessions and IP rate limiting deter casual quota resets within the same browser, but cannot completely prevent abuse across different browsers, devices, or networks.
- **Standalone MongoDB Transactions:** Multi-document operations use ACID transactions on replica sets / Atlas (`mongos`) and fall back to lock-guarded ordered operations on standalone local MongoDB instances.
- **Shared Groq Free-Tier Quotas:** Guest and authenticated traffic share the configured server `GROQ_API_KEY` limits.
- **No Cross-Conversation Memory Yet:** AI context remains scoped to the active conversation (SerpAPI search and cross-conversation memory are reserved for Phases 3–4).
