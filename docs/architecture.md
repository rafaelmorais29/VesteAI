# VesteAI - Architecture Decision Records

## Overview

This document records the key architectural decisions for the VesteAI application, a smart wardrobe with 3D virtual try-on capabilities.

---

## ADR 001: Monorepo Structure

**Status**: Accepted

**Context**: Need to share TypeScript types between frontend and backend, maintain consistent tooling, and simplify deployment.

**Decision**: Use npm workspaces with the following structure:
- `apps/web` - Next.js frontend
- `apps/api` - FastAPI backend
- `apps/worker` - Celery workers (future)
- `packages/shared` - Shared Zod schemas and types

**Consequences**: 
- Single `npm install` for all dependencies
- Shared types via `@vesteai/shared` package
- Unified linting, formatting, and testing

---

## ADR 002: Database - Supabase (PostgreSQL)

**Status**: Accepted

**Context**: Need managed PostgreSQL with auth, storage, realtime, and edge functions.

**Decision**: Use Supabase as the primary backend platform providing:
- PostgreSQL with Row Level Security (RLS)
- Built-in authentication (email/password, OAuth)
- Object storage for images and 3D models
- Realtime subscriptions for live updates
- Edge functions for serverless compute

**Consequences**:
- Vendor lock-in to Supabase ecosystem
- Reduced infrastructure management
- RLS policies enforce data isolation at database level
- Free tier generous for development

---

## ADR 003: Frontend - Next.js 14 App Router

**Status**: Accepted

**Context**: Need SEO-friendly, performant React application with TypeScript.

**Decision**: Next.js 14 with App Router, React Server Components, and TypeScript strict mode.

**Key Choices**:
- App Router for nested layouts and streaming
- Server Components by default, Client Components where needed
- Tailwind CSS for styling with design tokens
- shadcn/ui (Radix UI) for accessible components
- React Three Fiber for 3D rendering

**Consequences**:
- Learning curve for App Router patterns
- Excellent performance with RSC
- Type-safe routing with TypeScript

---

## ADR 004: Backend - FastAPI with SQLAlchemy 2.0

**Status**: Accepted

**Context**: Need high-performance Python API with async support, automatic OpenAPI docs, and type safety.

**Decision**: FastAPI with async SQLAlchemy 2.0, Pydantic v2, and Alembic migrations.

**Key Choices**:
- Async/await throughout for high concurrency
- Pydantic for request/response validation
- Alembic for database migrations
- Dependency injection for testability
- Structured logging with structlog

**Consequences**:
- Python 3.12+ required
- Async database drivers needed (asyncpg)
- Excellent auto-generated API documentation

---

## ADR 005: Authentication - JWT with Supabase Auth

**Status**: Accepted

**Context**: Need secure, scalable authentication with email/password and social login support.

**Decision**: Use Supabase Auth with custom JWT tokens for API access.

**Implementation**:
- Supabase handles user management, email confirmation, password reset
- Backend issues own JWT access/refresh tokens
- Access tokens: 24h expiry, Refresh tokens: 30 days
- RLS policies use `auth.uid()` for row-level security

**Consequences**:
- Two token systems (Supabase + custom)
- Custom tokens allow API-specific claims
- Refresh token rotation for security

---

## ADR 006: 3D Rendering - React Three Fiber + Three.js

**Status**: Accepted

**Context**: Need interactive 3D avatar and garment visualization in the browser.

**Decision**: React Three Fiber (R3F) with Drei helpers for declarative 3D in React.

**Key Choices**:
- GLB/glTF as primary 3D format
- Three.js r166+ for modern features
- Drei for orbit controls, environment, loaders
- GLTFLoader for model loading
- InstancedMesh for performance optimization

**Consequences**:
- WebGL required (broad browser support)
- Bundle size increase (~100KB gzipped)
- Need to optimize models for web (< 500KB each)

**Nota (implementação atual)**: o avatar e as peças ainda não usam GLB. Ambos são
gerados proceduralmente no cliente (`buildTubeGeometry`); ver ADR 021. A camada
`Garment3DProvider` continua sendo o ponto de troca para malhas escaneadas.

---

## ADR 007: AI Integration - Provider-Agnostic Layer

**Status**: Accepted

**Context**: Multiple AI providers (OpenAI, Anthropic, Google) with different APIs and capabilities.

**Decision**: Create abstract interfaces for each AI capability:
- `GarmentAnalyzer` - Image classification and metadata extraction
- `Garment3DGenerator` - 3D model reconstruction from photos
- `VirtualTryOnProvider` - Generative try-on images
- `FashionRecommendationService` - Outfit recommendations
- `EventInterpreter` - Natural language event parsing

**Implementation**:
- Factory pattern for provider selection via config
- Mock implementations for development
- Cost tracking and rate limiting per provider
- Fallback chain for production resilience

**Consequences**:
- Additional abstraction layer complexity
- Easy to swap/add providers
- Can optimize costs per use case

---

## ADR 008: Garment 3D Pipeline - Multi-Level Quality

**Status**: Accepted

**Context**: Single photos cannot fully reconstruct 3D garments; need graceful degradation.

**Decision**: Implement explicit quality levels:
1. **Full Reconstruction** - Multi-angle photos → 3D mesh (Tripo3D, Meshcapade)
2. **Texture Transfer** - Single photo → Base mesh + texture mapping
3. **Proxy Visualization** - 2D image on plane with basic shading

**State Machine**:
```
received → analyzing → reconstructing → review_required → completed
                ↓              ↓              ↓
              failed       failed        failed
```

**Consequences**:
- Honest about technical limitations
- Always usable fallback
- Clear user expectations

---

## ADR 009: Async Processing - Celery + Redis

**Status**: Accepted

**Context**: 3D generation and AI processing take minutes; cannot block HTTP requests.

**Decision**: Celery with Redis broker for persistent task queue.

**Task Types**:
- `garment_3d_generation` - Long-running (minutes)
- `garment_analysis` - Fast (seconds)
- `outfit_preview_render` - Medium (10-30s)
- `virtual_tryon_generation` - Variable
- `avatar_generation` - Fast

**State Tracking**:
- Persistent job records in PostgreSQL
- Progress updates via WebSocket/Realtime
- Automatic retry with exponential backoff
- Dead letter queue for failed tasks

**Consequences**:
- Additional infrastructure (Redis, workers)
- Complexity in task monitoring
- Horizontal scaling capability

---

## ADR 010: Weather Integration - Open-Meteo

**Status**: Accepted

**Context**: Need free, reliable weather API for outfit recommendations.

**Decision**: Open-Meteo (no API key required, generous limits, global coverage).

**Implementation**:
- Cache responses for 1 hour
- Fallback to cached data on API failure
- Support for current, hourly, and 7-day forecasts
- Geocoding via OpenStreetMap Nominatim

**Consequences**:
- The public endpoint is for non-commercial use. The API supports the Open-Meteo customer endpoint and a server-side key for commercial use. [Open-Meteo terms](https://open-meteo.com/en/terms)
- Rate limits apply (10k/day free)
- No severe weather alerts

---

## ADR 011: File Storage - Supabase Storage

**Status**: Accepted

**Context**: Need secure, scalable storage for user photos and 3D assets.

**Decision**: Supabase Storage with RLS policies.

**Buckets**:
- `garments` - Original photos (private, user-scoped)
- `garment-assets` - 3D models and textures (private)
- `garment-processed` - Background-removed images (private)
- `avatars` - Avatar images (public)
- `outfits` - Outfit previews (private)

**Security**:
- Signed URLs for private access
- File type and size validation
- Automatic thumbnail generation via Edge Function
- CDN enabled for public buckets

---

## ADR 012: State Management - Zustand + React Query

**Status**: Accepted

**Context**: Need client-side state management for UI and server state synchronization.

**Decision**: 
- **Zustand** for global UI state (avatar, UI preferences, cart)
- **TanStack Query (React Query)** for server state (garments, outfits, weather)
- **React Context** for auth and theme

**Consequences**:
- Minimal boilerplate
- Excellent TypeScript support
- Automatic caching and refetching

---

## ADR 013: Internationalization - pt-BR First

**Status**: Accepted

**Context**: Primary target market is Brazil; need proper localization.

**Decision**: Build for pt-BR first with i18n infrastructure for future languages.

**Implementation**:
- `next-intl` for routing and translations
- Metric units (cm, kg, °C) by default
- Brazilian date/time formats (DD/MM/YYYY, 24h)
- Currency BRL with proper formatting

---

## ADR 014: Testing Strategy

**Status**: Accepted

**Decision**: Multi-layer testing approach:

| Layer | Tool | Coverage Target |
|-------|------|-----------------|
| Unit (Frontend) | Jest + React Testing Library | 70% |
| Unit (Backend) | Pytest + AsyncClient | 80% |
| Integration | Pytest + Testcontainers | Critical paths |
| E2E | Playwright | Core user flows |
| Visual | Chromatic/Storybook | UI components |

**Consequences**:
- CI/CD pipeline with multiple test stages
- Test databases via Testcontainers
- Mock external APIs in unit tests

---

## ADR 015: Deployment - Docker + Cloud

**Status**: Accepted

**Decision**: Containerize all services for consistent deployment.

**Targets**:
- **Development**: Docker Compose with hot reload
- **Staging**: Kubernetes (K3s) or managed containers
- **Production**: Kubernetes (EKS/GKE) or Vercel (frontend) + Cloud Run (backend)

**Configuration**:
- Environment-specific `.env` files
- Secrets via cloud secret manager
- Health checks for all services
- Blue-green deployments for zero-downtime

---

## ADR 016: Security - Defense in Depth

**Status**: Accepted

**Decision**: Implement security at multiple layers:

1. **Network**: VPC, security groups, WAF
2. **Transport**: TLS 1.3 everywhere
3. **Application**: 
   - Input validation (Pydantic/Zod)
   - SQL injection prevention (ORM)
   - XSS prevention (React auto-escaping)
   - CSRF protection (SameSite cookies)
   - Rate limiting (API gateway)
4. **Data**: 
   - RLS policies (database)
   - Encryption at rest (Supabase)
   - Field-level encryption for PII
5. **Operations**:
   - Audit logging
   - Dependency scanning (Dependabot)
   - Secret rotation

---

## ADR 017: Observability - Structured Logging + Metrics

**Status**: Accepted

**Decision**: 
- **Logging**: structlog with JSON output, correlation IDs
- **Metrics**: Prometheus client + Grafana dashboards
- **Tracing**: OpenTelemetry (future)
- **Errors**: Sentry for error tracking
- **Uptime**: Health check endpoints

**Key Metrics**:
- API latency (p50, p95, p99)
- Error rates by endpoint
- Queue depth and processing time
- Auth success/failure rates
- 3D generation success rate

---

## ADR 018: Cost Optimization

**Status**: Accepted

**Decision**: Implement cost controls from day one:

- **AI APIs**: 
  - Mock providers for development
  - Request caching for repeated queries
  - Token counting and budget alerts
  - Fallback to cheaper models
- **3D Generation**: 
  - Queue with priority tiers
  - Batch processing for efficiency
  - Model optimization (decimation, compression)
- **Storage**: 
  - Automatic cleanup of temp files
  - Image optimization (WebP, thumbnails)
  - Lifecycle policies for old assets
- **Compute**: 
  - Spot instances for workers
  - Autoscaling based on queue depth
  - Scheduled scaling for predictable loads

---

## ADR 019: Accessibility - WCAG 2.1 AA

**Status**: Accepted

**Decision**: Build accessible by default using Radix UI primitives.

**Requirements**:
- Semantic HTML
- Keyboard navigation
- Focus management
- ARIA labels where needed
- Color contrast (4.5:1 minimum)
- Reduced motion support
- Screen reader testing

---

## ADR 020: Privacy - LGPD Compliance

**Status**: Accepted

**Decision**: Implement privacy by design for Brazilian LGPD:

- **Data Minimization**: Only collect necessary data
- **Consent**: Explicit opt-in for AI processing
- **Access**: User data export (JSON/CSV)
- **Deletion**: Complete account deletion with cascade
- **Portability**: Structured data export
- **Retention**: Auto-delete temp files, configurable retention
- **DPO**: Documented data processing activities

---

## ADR 021: Avatar Paramétrico a partir de Medidas

**Status**: Aceito (implementado)

**Contexto**: O produto promete "ver o look no seu corpo". Reconstrução 3D por fotos
(body scan) exigiria provedor dedicado, várias fotos calibradas e processamento
assíncrono — nada disso está disponível no ambiente atual. Mesmo assim, um manequim
genérico não responderia à principal pergunta do usuário: "como isso fica em mim?".

**Decisão**: Gerar o avatar no navegador a partir de medidas antropométricas.

- Circunferências viram raio de seção: `r = C / 2π`.
- Cada anel do tronco é uma elipse (largura ≠ profundidade), interpolada com
  Catmull-Rom para uma superfície lisa.
- Altura, comprimento de braço/perna e largura de ombros posicionam cabeça,
  membros e articulações; bíceps/coxa/pescoço definem as espessuras.
- O *rig* resultante é a única fonte de verdade: corpo e roupas leem o mesmo
  perfil (`torsoAt`), então qualquer mudança de medida move os dois juntos.
- Estado persistido em `avatar_profiles` (altura, peso, medidas, tipo de corpo, tom de pele).

**Consequências**:

- Resposta imediata (sem upload, sem fila, sem custo de GPU) e funciona offline no cliente.
- Não captura características individuais (postura, formato de rosto, distribuição
  de gordura) — é uma aproximação, não um escaneamento. A UI declara isso.
- Roupas são malhas paramétricas por categoria, sem simulação de tecido.
- Caminho de evolução: trocar o gerador por um GLB escaneado mantendo a mesma
  interface `AvatarRig` e os mesmos campos de perfil.

---

## ADR 022: Fotos das Peças em Disco Local com Normalização

**Status**: Aceito (implementado)

**Contexto**: O guarda-roupa precisa aceitar fotos tiradas na hora (câmera do celular) ou
escolhidas da galeria, com prévia antes de salvar. Storage gerenciado (Supabase Storage)
exigiria credenciais e rede; o ambiente local não tem nenhum dos dois.

**Decisão**: Armazenar as imagens no disco da API (`settings.UPLOAD_DIR`, padrão
`apps/api/uploads`) e servi-las por `StaticFiles` em `/media`.

- `POST /v1/garments/{id}/images` (multipart) valida MIME/tamanho, abre com Pillow,
  corrige a orientação EXIF e grava **JPEG de até 1600 px** + **thumbnail de 520 px**.
- A primeira imagem do usuário vira `is_primary`; a resposta devolve caminhos relativos
  (`/media/...`), resolvidos no cliente por `mediaUrl()`.
- O frontend envia a foto depois de criar a peça (o arquivo só sai do navegador no
  "Salvar"), com prévia local via `URL.createObjectURL`.
- Trocar a foto pelo cartão envia nova imagem primária; excluir a peça remove a pasta.

**Consequências**:

- Funciona sem chave externa e sem custo; o volume fica no servidor da API.
- Em produção, o diretório precisa de volume persistente (ou trocar por um storage
  compatível, mantendo o mesmo contrato `url`/`thumbnail_url`).
- Fotos são evidência visual da peça, **não** textura 3D: a malha continua procedural.

---

## Revision History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2024-01-15 | Architecture Team | Initial version |
