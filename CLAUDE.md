# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

**SFFSyC** — Sistema de la Subdirección de Fortalecimiento Familiar, Social y Comunitario del DIF Municipal de Chihuahua. Internal operational tool (not public software) for managing community centers, beneficiaries, classes, and events.

## Commands

```bash
npm run dev          # Start dev server (localhost:3000)
npm run build        # prisma generate + next build — always run before pushing
npm run lint         # ESLint check
npm run db:studio    # Prisma Studio (visual DB browser)
npm run db:migrate   # Create and apply a migration (uses DIRECT_URL)
```

**Critical**: Run `npm run build` locally before every `git push`. Vercel will reject the deploy on TypeScript errors. ESLint is intentionally disabled in builds (`eslint.ignoreDuringBuilds: true` in `next.config.mjs`) so only TypeScript errors block deploys.

**Applying schema changes**: the Vercel build runs `prisma generate` (not `migrate`), so new tables/columns must be created in the DB separately. For additive, non-destructive changes the safe pattern is a SQL file in `prisma/sql/` applied with `npx prisma db execute --file <f>.sql --schema prisma/schema.prisma` (uses `CREATE ... IF NOT EXISTS`), then `npx prisma generate` to refresh the client types. Avoid `prisma migrate dev` against Supabase (shadow-DB/drift risk).

**Every new table must enable Row-Level Security** in the same SQL file: `ALTER TABLE public.<tabla> ENABLE ROW LEVEL SECURITY;` with no policies. Supabase exposes the `public` schema through its REST API (PostgREST); without RLS the `anon` role can read, insert and delete rows (Security Advisor error `rls_disabled_in_public`). The app is unaffected because Prisma connects as `postgres`, which has BYPASSRLS, and nothing uses `supabase-js`. See `prisma/sql/rls_tablas_eventos.sql`.

## Stack

- **Next.js 14** App Router (no Pages Router anywhere)
- **TypeScript** strict mode
- **Prisma 6** — ORM, schema at `prisma/schema.prisma`
- **Supabase PostgreSQL** — two connection strings required:
  - `DATABASE_URL` → pooler port **6543** with `?pgbouncer=true` (for app queries)
  - `DIRECT_URL` → direct port **5432** (for `prisma migrate`)
- **NextAuth v5** (`next-auth@5.0.0-beta.31`) — JWT strategy, Credentials provider, bcrypt passwords
- **shadcn/ui v2** + **Tailwind CSS v3**
- **Deployed on Vercel**

## Architecture

### Route structure

All authenticated pages live under `app/(app)/` (route group). The group layout at `app/(app)/layout.tsx` calls `requerirSesion()` and wraps everything in `<AppShell>`. Public routes are only `/login` and `/` (redirect).

```
app/
├── (app)/              # Authenticated — all guarded by layout
│   ├── layout.tsx      # Auth check + AppShell wrapper
│   ├── dashboard/      # Home screen with metrics
│   ├── centros/        # Community centers CRUD
│   ├── beneficiarios/  # Beneficiaries CRUD + inscriptions
│   ├── captura-mensual/ # Monthly attendance capture
│   ├── catalogos/      # Catalogs: classes, coordinadoras, profesores
│   ├── datos/          # Excel import/export
│   ├── eventos/        # Events (Verano DIFertido)
│   └── admin/          # System administration (users)
├── login/              # Public
├── global-error.tsx    # Root-level error boundary (plain HTML/inline styles)
└── (app)/error.tsx     # App-level error boundary (shadcn UI)
```

### Auth flow

`middleware.ts` → `auth.config.ts` (`authorized` callback) → page.

- `middleware.ts` imports `auth.config.ts` only — **no Prisma** — because it runs on the edge.
- `auth.ts` is the full NextAuth config with Prisma, used only server-side (login, session reading).
- JWT carries: `id`, `nombre`, `rol`, `zonaId`. No `areasPermitidas` in JWT.
- Session type is declared in `types/next-auth.d.ts`.
- To guard a page: `const session = await requerirSesion()` from `lib/session.ts`.

### Server Actions pattern

Every mutation uses a Server Action returning `ResultadoAccion` from `lib/acciones.ts`:

```typescript
// Always re-verify session inside the action, never trust the UI alone
await requerirSesion()
// Return typed result, never throw to the client
return exito("Guardado") | fallo("Mensaje de error")
```

The UI checks `r.ok` and calls `toast.success` / `toast.error`. Never `throw` from an action.

### Data layer

`lib/data/*.ts` files contain read-only DB queries (no mutations). Mutations live in `actions.ts` files colocated with their route. Schemas for validation are in `lib/schemas/*.ts` (Zod).

### Domain model (simplified)

```
Zona (4 fixed: Norte A, Norte B, Sur A, Sur B)
 └── Centro (community center)
      └── ClaseCentro (class instance at a center)
           └── Inscripcion ←→ Beneficiario
```

Coordinadoras are assigned to zonas and centros but are separate from system users (`UsuarioSistema`).

### User / access system

- All system users get `rol: "admin"` in the DB (the rol enum exists for business logic filtering — `coordinadora_zona` restricts dashboard metrics to one zone — but the UI does not expose role selection).
- **Area access** (`areasPermitidas: string[]`) is stored in the `areas_permitidas` column (TEXT[]) in `usuarios_sistema`. It is **not** in the JWT or session.
- `lib/areas.ts` is the single source of truth for area definitions. It must stay pure TypeScript (no React, no icons) to remain importable from the edge middleware.
- `normalizarAreas()`: if all or none selected → saves `[]` (= full access). Subset → saves the restriction. Empty array always means unrestricted.
- **Enforcement is server-side, read from the DB on every request** (`lib/acceso.ts`, not the JWT, so revoking or deactivating applies immediately): section folders have a `layout.tsx` calling `requerirArea("<area>")` (`centros`, `beneficiarios`, `captura-mensual`, `catalogos`, `datos` → `centros-comunitarios`; `eventos` → `eventos`), and **every Server Action** of those sections calls `requerirArea(...)` instead of `requerirSesion()`. Denials redirect to `/sin-acceso`. Oficios and Centro STEM use their own checks (`lib/oficios/acceso.ts`, `lib/stem/acceso.ts`). The Excel export route checks the section per entity. New actions MUST call the guard of their section.
- **Administración** (users, passwords, zonas) requires `usuarios_sistema.es_admin_sistema = true` (`requerirAdminSistema()` in `app/(app)/admin/layout.tsx` and in every admin action). It defaults to false; a user cannot remove it from themselves. Never use `rol` for permissions (almost everyone has `rol = "admin"`).
- The sidebar and the dashboard show only the sections the user can use (`AppShell` gets `areasVisibles` and `verAdministracion` from `app/(app)/layout.tsx`).

### Navigation

`lib/navegacion.ts` defines sidebar appearance: icons and module links per area. Area IDs here must match area IDs in `lib/areas.ts`.

### UI conventions

- **Colors**: `gobierno` (#1A3A6B, dark blue), `agua` (#2E8B7A, teal), `superficie` (#F5F6FA, page background).
- **Primary actions** use `bg-agua hover:bg-agua-600`. Navigation/admin accents use `bg-gobierno`.
- All shadcn/ui `<FormLabel>`, `<FormControl>`, `<FormDescription>`, `<FormMessage>` **must** be inside a `<FormField>` render prop — using them outside crashes with `useFormField should be used within <FormField>`.
- Toasts via `sonner` (`toast.success` / `toast.error`). Page-level errors use the `error.tsx` boundary.
- **Links**: always `import Link from "@/components/ui/enlace"`, never `next/link` directly. It defaults to `prefetch={false}`: Next's automatic prefetch fired one server request (session + DB query) per visible link, and long lists made the app slow. `PantallaCargando` covers the click instead.

### Performance

Vercel functions run in **pdx1** (`vercel.json`), the same region as the Supabase DB (us-west-2). In iad1 every query took ~300 ms (even `SELECT 1`); in pdx1 ~10 ms. Don't remove the region setting or move the DB without moving the other.

### Excel import/export

User-facing exports (Entregas, STEM reportes) are pasted elsewhere, so they carry **no formatting**: only a bold header row (and the Entregas folio styled as a link, blue + underline) — no column widths, frozen panes, wrap, colours or number formats (dates/percentages as text in STEM). Empty cells are written as `""`, not left blank: a blank neighbour lets long text overflow, and Excel then copies it as a merged cell (colspan) that Google Sheets refuses to turn into a table.


`lib/excel/` handles beneficiary data. `exceljs` is used. The export route is at `app/api/datos/exportar/route.ts`. Import is a Server Action in `app/(app)/datos/actions.ts`.

### Events module — Verano DIFertido 2026

`lib/eventos/verano.ts` is the single source of truth: dates, groups (Botzitos → Megatronix), age ranges, shirt sizes, the full **reglamento** text, and `folioVerano(id)` (folios are derived from the row id, `VD26-0001` — not stored).

**Public inscription** lives at `/verano` (top-level route, **outside** `(app)`, no login). It is allowed without a session via an explicit check in `auth.config.ts` (`authorized` returns true for paths starting with `/verano`). The same form serves both families self-registering on their phones and staff capturing on laptops. Submitting calls the public Server Action `app/verano/actions.ts` → writes to `inscripciones_verano` → shows a folio confirmation screen. The group/equipo is derived from age server-side at submit.

**Expedientes** (authenticated): `/eventos/verano-difertido/inscripciones` lists inscriptions; `/eventos/verano-difertido/inscripciones/[id]` shows the printable file. Printing relies on `print:hidden` on the sidebar/header in `app-shell.tsx` so only the `ExpedienteVerano` document prints — it replicates the physical form **without** the reglamento. The old `/eventos/verano-difertido/inscripcion` route now redirects to `/verano`.

`autorizados` (up to 3 pickup contacts) is stored as a `Json`/`jsonb` column, typed as `AutorizadoVerano[]` in `lib/data/verano.ts`.

### Oficios module

Bitácora of incoming official letters (`/oficios`, authenticated). `lib/oficios/catalogos.ts` is the single source of truth (estados, áreas responsables, tipos, prioridades, `folioOficio` → `OF26-0001`, plazo `semaforo`). The folio is assigned when the scan is uploaded (`registrarOficio`), restarts each year, and is never reused — a mistaken upload is annulled (`estatus = "baja"`), never deleted. Scans live in `oficios_archivos` (bytea, ≤4 MB; images are downscaled in the browser to ≤1568 px) and are served by `app/api/oficios/[id]/archivo/route.ts`, which checks the session itself. Every change writes a row to `oficios_movimientos` (the accountability trail). Each oficio has two numbers: `numeroRecepcion` is the DIF Dirección's handwritten reception number (top-left, `01319/26`, normalized by `normalizarNumeroRecepcion` in `catalogos.ts`, which fixes the slash read as `1`/`(`), and `numeroOficio` is the sender's printed number (top-right). `idBitacora` keeps the old Google Sheets ID (`B7-002`) of imported historical oficios. **Access** is enforced server-side by `lib/oficios/acceso.ts` (`accesoOficios()` reads the user row on every request, not the JWT): the user needs the `oficios` section in `areas_permitidas`, and `usuarios_sistema.areas_oficios` (TEXT[], empty = all) limits which `areaResponsable` values they see — plus, always, the oficios they registered (`creadoPorId`). Every oficios query, action, the scan route and the Excel export take its `filtro`; never query `prisma.oficio` for the UI without it.

AI reading (`lib/oficios/ia.ts`) uses the Anthropic SDK with structured outputs (`client.beta.messages.parse` + `betaZodOutputFormat`). The AI only **proposes**; a person confirms (`revisado`). In the UI the AI is always called **Lirabot** (never "IA"/"Claude") and money is never shown: users see Lirabot's daily "Energía" (`OFICIOS_LIMITE_DIARIO` reads per Chihuahua day, default 30); when it runs out the message is "Lirabot está cansado, espera hasta mañana". Every call is still logged with tokens and estimated cost in `oficios_lecturas`, and a hidden monthly cap (`OFICIOS_TOPE_MENSUAL_USD`, default 15) also blocks calls. Other env vars: `ANTHROPIC_API_KEY` (set in Vercel; without it the module works with manual capture), optional `OFICIOS_MODELO` (default `claude-opus-5-5`), `OFICIOS_ESFUERZO` (default `low`). The bandeja shows only pending oficios by default; concluded/archived ones live in the "Archivo" tab. Pages that trigger AI reads export `maxDuration = 60`; `next.config.mjs` raises the Server Action body limit to 5 MB.

### Entregas module

Yearly in-kind deliveries (`/entregas`, tables `entregas_*` from `prisma/sql/entregas.sql`, section `entregas`). `lib/entregas/catalogos.ts` is the pure source of truth. A **campaña** ("Dulces y piñatas 2026") has a folio `prefijo` (fixed once folios exist) and `articulos` JSON `[{clave, nombre, disponible}]`; each **solicitud** gets `PREFIJO-###` when its scan is uploaded (`registrarSolicitud`), stores per-article `cantidades` JSON `{clave: {solicitado, autorizado}}`, and moves `recibida → autorizada → contactada → entregada` (or `no_procede`); each solicitud also has a `canalizacion` (`dif_municipal` / `desarrollo_humano` / `por_revisar`, or free text typed via "Otra (escribir)"; `normalizarCanalizacion` maps a typed label back to its key; column from `prisma/sql/entregas_canalizacion.sql`) proposed from its categoría by `canalizacionSugerida` (iglesia, comité de vecinos, ciudadano, escuela, club del abuelo → Desarrollo Humano; asociación civil → DIF Municipal; the rest por revisar) and editable by hand (the Presidenta's commitments go to DIF Municipal manually); Lirabot only proposes it while it is still `por_revisar`. The Excel has a Canalización column instead of the event date, which goes inside "Qué solicita" and "Observaciones"; authorizing requires quantities, delivering stores `fecha_entrega` + `recibio`. Scans in `entregas_archivos` (served by `app/api/entregas/[id]/archivo`), Excel by `app/api/entregas/[id]/exportar` (with a link to each solicitud). Lirabot reads solicitudes via `lib/entregas/ia.ts`, which reuses the Oficios helpers; `entregas_lecturas` counts toward the same daily energy and monthly cap (`lecturasDeHoy` / `gastoDelMes` sum both tables). The DDN 2026 Google Sheet was imported as a closed campaign.

### Centro STEM module

Robotics classes at Centro STEM San Quintín (`/stem`, tables `stem_*` from `prisma/sql/centro_stem.sql`). `lib/stem/catalogos.ts` is the pure source of truth (days, school grades, parentesco, attendance states, `datosDeCurp` → birth date + sex, `fechasDeClase`, `seEmpalman`, `estadoCurso` computed from dates; only `cancelado` is stored, `folioAlumno` → `ST-0001`). Model: **Clase** (catalog, e.g. VEX IQ) → **Profesor** (`stem_profesores`, linked 1:1 to a `UsuarioSistema` with `rol = profesor_stem`, plus the clases they can teach) → **Curso** (clase + profesor + dates + days + hours + cupo) → **Inscripción** ↔ **Alumno** (unique `curp`; re-enrolment reuses the same alumno) → **Sesión** (one per class date with attendance taken) → **Asistencia** (`asistio` / `falta` / `justificada`; justified don't count against %).

Access (`lib/stem/acceso.ts`, read from the DB each request): admins are non-professor users with the `centro-stem` section; professors are confined by `auth.config.ts` to `/stem/mis-cursos` (any other route redirects there, including `/login`) and `puedeVerCurso` limits them to their own courses — they see students' full info and take attendance, but cannot enrol, edit or cancel. `AppShell` gets `soloProfesor` to show only "Mis cursos". Server rules in `app/(app)/stem/actions.ts`: profesor must teach the clase, no schedule overlap for the same profesor, cupo enforced, attendance only on real class dates up to today, CURP never duplicated. Profesores are hidden from Administración → Usuarios (managed in Centro STEM → Profesores).

`/stem/horario` is the weekly timetable (rows = distinct time slots, columns = days). `/stem/reportes` builds reports: `lib/stem/reportes.ts` (pure) defines the report types, periods (`mes`/`anio`/`rango`/`todo`) and the URL params (`leerParametros`/`aQuery`); `lib/data/stem-reportes.ts` (`generarReporte`) returns a generic `{metricas, columnas, filas}`; the page and the Excel route `app/api/stem/reportes` (admins only, checks the DB itself) use the same params, so the download is exactly what is on screen. A course is in the period if its dates overlap it; classes taught and attendance count only sessions dated inside it; inscriptions count by `fechaInscripcion`.

## Key constraints (do not change without reason)

- `prisma/schema.prisma`: records are never deleted — all have an `estatus` field. Age is never stored — always calculated from `fechaNacimiento`.
- `auth.config.ts` must not import Prisma or any Node.js-only module (edge constraint).
- `lib/areas.ts` must not import React, Lucide, or any browser/Node-only module (edge constraint).
- Passwords are always hashed with bcrypt before storing. The `passwordHash` field is never selected in queries that return data to the UI.
- A user cannot deactivate their own account (`cambiarEstatusUsuario` checks session ID vs target ID).
