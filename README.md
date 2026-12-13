# Bedsheet Store

Next.js and PostgreSQL project for a premium bedsheet store. Phase 2 adds private owner sign-in to the responsive admin dashboard. The dashboard’s sales and product figures remain preview data; product creation is not yet connected to PostgreSQL.

## Run the app

Use Node.js 24.22.0, pinned in `.nvmrc`. In the project folder, run:

```bash
node --version
npm install
npm run dev
```

Open <http://localhost:3000>. Signed-out visits to the dashboard redirect to `/sign-in`.

## Local database

The project uses the local PostgreSQL database `bedsheet_store`. Keep the real `DATABASE_URL` and `BETTER_AUTH_SECRET` in `.env`; `.env.example` has placeholders only. Apply new schema changes with a named migration, then regenerate Prisma Client:

```bash
npm run db:migrate -- --name describe_change
npm run db:generate
```

Check migration state with `npx prisma migrate status`.

## Create the first owner account

Public sign-up is disabled. Create the first owner from the project terminal; Better Auth will prompt for the password. Do not pass a password as a command-line argument or share it in chat.

```bash
npm run auth:create-admin -- --email "your-owner-email@example.com" --name "Store Owner" --role admin
```

## Project map

```text
src/app/                         Next.js routes, sign-in page, and design tokens
src/components/dashboard/        Responsive admin dashboard shell
src/features/auth/               Sign-in form and sign-out action
src/features/catalog/schemas/    Zod input validation for catalog data
src/lib/auth.ts                  Better Auth server configuration
src/lib/auth/guards.ts            Server-side admin session guard
src/lib/prisma.ts                Server-only Prisma export
prisma/schema.prisma              Catalog, orders, inventory, and auth data
prisma/migrations/                Versioned SQL changes to PostgreSQL
docs/api-curl-examples.md         cURL guide for auth and protected routes
roadmap.txt                       Phase plan and readiness gates
```

## Checks

```bash
npm run lint
npx tsc --noEmit
npx prisma migrate status
npm run build
```
# Bedsheet-Store
