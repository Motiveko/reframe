# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build and Development Commands

```bash
# Development
pnpm dev                    # Start all apps in dev mode (API, web, workers)
pnpm build                  # Build all packages and apps
pnpm lint                   # Run ESLint across all packages
pnpm typecheck              # Run TypeScript type checking
pnpm test                   # Run all tests
pnpm format                 # Format code with Prettier

# Running specific app
pnpm --filter api dev       # Run only API
pnpm --filter web dev       # Run only web
pnpm --filter notification-worker dev  # Push notification worker
pnpm --filter cbt-worker dev           # CBT domain worker

# Running single test
pnpm --filter api test -- --testPathPattern="filename"
pnpm --filter web test -- --testPathPattern="filename"

# Database migration
pnpm --filter api typeorm migration:generate -- -n MigrationName
pnpm --filter api typeorm migration:run

# Local infrastructure (PostgreSQL, Redis, MinIO, etc.)
docker compose -f infra/docker-compose-local.yml up -d
```

## Architecture Overview

**Monorepo Structure (Turbo + pnpm)**

```
/apps
  /api                  # Express.js backend (TypeORM, tsyringe DI, Passport.js)
  /web                  # React 19 + Vite frontend (React Router v7, Zustand, TanStack Query)
  /notification-worker  # 푸시 알림 전송 전담 워커 (web-push, BullMQ)
  /cbt-worker           # CBT 도메인 백그라운드 처리 워커 (스케줄링, 이벤트 트리거)

/packages
  /entities            # TypeORM database entities (shared)
                       #   기존: User, AuthProvider, PushSubscription
                       #   CBT: UserProfile, UserSettings, MoodEntry, ThoughtDiary, Journal,
                       #        ChatSession, ChatMessage, DailyMission, UserMissionAssignment,
                       #        CopingTool, CopingToolUsage, EducationalContent, UserContentProgress,
                       #        Badge, UserBadge, UserStreak, LlmUsage
  /interfaces          # TypeScript interfaces/types (shared)
                       #   CBT: Mood DTOs, ThoughtDiary DTOs, Chat DTOs, Journal DTOs,
                       #        Mission DTOs, Analytics DTOs, LLM types (LlmProvider, LlmMessage, etc.)
  /ui                  # React UI component library (Radix UI based)
  /hooks               # Shared React hooks
  /logger              # Winston logger wrapper
  /notification        # Notification service utilities
  /utils               # Common utility functions
  /constants           # Shared constants
                       #   CBT: EMOTION_TAGS, COGNITIVE_DISTORTIONS, MISSION_CATEGORIES,
                       #        COPING_TOOL_CATEGORIES
  /eslint-config       # Shared ESLint configuration
  /typescript-config   # Shared TypeScript configurations
  /jest-presets        # Jest configuration presets
```

## Key Patterns

**API (`/apps/api`):**
- Entry: `src/index.ts` → `src/app.ts`
- Feature-based modules in `/features` (controllers, services, repositories)
- Dependency injection via tsyringe (`@injectable()`, `@inject()`)
- Route binding: Controllers extend base controller, routes auto-registered
- Auth flow: Passport.js Google OAuth → express-session → Redis store
- Middleware chain: request context → logging → body parsing → helmet → CORS → session → passport → routes
- LLM 통합: `src/lib/llm/` - Provider 추상화 (Strategy 패턴), Gemini 기본
- SSE 스트리밍: Chat 메시지, Journal AI 분석 엔드포인트에서 `text/event-stream` 사용
- 데이터 암호화: `src/lib/encryption.ts` - AES-256-GCM (채팅 내용, 사고 일지, 일기)
- Feature 모듈: user, storage, push, test (기존) + onboarding, chat, mood, thought-diary, journal, mission, coping-tool, education, analytics, settings (CBT)

**Web (`/apps/web`):**
- Entry: `src/main.tsx`
- SSR server in `/server` (Express + vite-node)
- Feature-based pages in `/features` and `/pages`
- API client with axios + TanStack Query
- State: Zustand with slice pattern for scaling
- 네비게이션: 하단 5탭 (홈, 기록, 상담, 도구, 분석)
- 차트: Recharts (감정 트렌드, 통계 시각화)
- 애니메이션: framer-motion (온보딩, 호흡 운동, 축하 효과, 페이지 전환)
- 마크다운: react-markdown (교육 콘텐츠 렌더링)

**notification-worker (`/apps/notification-worker`):**
- 큐: `reframe-api-action-events`
- 푸시 알림 전송 전담 (web-push). 도메인 로직을 포함하지 않음
- API 또는 cbt-worker가 큐에 발행한 알림 이벤트를 소비하여 푸시 알림 발송
- 엔티티: PushSubscription만 사용

**cbt-worker (`/apps/cbt-worker`):**
- 큐: `reframe-cbt-jobs`
- CBT 도메인 백그라운드 처리 전담. 알림이 필요한 경우 notification-worker 큐에 이벤트 발행하여 위임
- 스케줄링(Cron) 잡: daily-mission-assign (00:05 KST), streak-calculate (00:10 KST), llm-usage-aggregate (01:00 KST)
- 리마인더 잡 (매분): mood-reminder-check, journal-reminder-check, mission-reminder-check → 대상자 확인 후 notification-worker에 알림 위임
- 이벤트 트리거 잡: badge-check (API 이벤트), incomplete-diary-notify (24시간 지연)
- 엔티티: CBT 관련 엔티티 전체 사용 (UserProfile, UserSettings, UserStreak, MoodEntry, ThoughtDiary, Journal, DailyMission, UserMissionAssignment, Badge, UserBadge, LlmUsage 등)

> **워커 분리 원칙:** notification-worker는 푸시 알림 발송만 담당한다. "누구에게 언제 알림을 보낼지" 판단과 도메인 데이터 처리는 cbt-worker가 수행하고, 실제 발송은 notification-worker에 위임한다. 새로운 백그라운드 잡을 추가할 때 이 원칙을 따른다.

## LLM Integration

- **Provider:** Google Gemini (기본), 추상화 인터페이스(`LlmProvider`)로 다른 프로바이더 전환 가능
- **위치:** `/apps/api/src/lib/llm/`
- **시스템 프롬프트:** `/apps/api/src/lib/llm/prompts/` - CBT 상담사 역할, 한국어, 소크라테스식 문답
- **컨텍스트:** 슬라이딩 윈도우 (최근 20개 메시지)
- **Rate Limiting:** Redis 기반, 분당 10 / 시간당 60 / 일당 200 요청
- **Safety:** 위기 키워드 감지(`crisis-detector.ts`) → 전문 상담 연락처 자동 안내

## PWA

- `manifest.json` - standalone, portrait, 한국어 앱명
- 서비스 워커 캐싱: App Shell (Cache First), API (Stale While Revalidate)
- 오프라인 폴백 페이지
- 설치 프롬프트 배너 (`beforeinstallprompt`)
- 푸시 알림 카테고리: 감정 기록, 일기, 미션, 스트릭, 배지, 미완성 일지

## Security

- 민감 데이터 AES-256-GCM 암호화 (채팅 내용, 사고 일지, 일기)
- 사용자별 데이터 스코핑 (모든 쿼리에 userId 필수)
- LLM API 키 서버 사이드 관리 (클라이언트 미노출)
- 프롬프트 인젝션 방지 (시스템/사용자 프롬프트 분리, 입력 길이 제한)
- LLM Rate Limiting (Redis 슬라이딩 윈도우)

## Infrastructure Services (Local)

Docker compose (`infra/docker-compose-local.yml`) provides:
- PostgreSQL 15 (port 5432)
- Redis (port 6379)
- MinIO S3-compatible storage (ports 9000/9001)
- Bull Board job queue UI (port 3009)
- Grafana + Loki for logs (port 3101)

## Testing

- Backend: Jest + Supertest (`@repo/jest-presets/node`)
- Frontend: Jest (`@repo/jest-presets/browser`)
- Test database used for integration tests (setup/teardown patterns in API tests)

## Documentation

프로젝트 문서는 `/docs` 디렉토리에 위치한다.

- **`docs/spec.md`** — 세부 기획서 (데이터 모델, API, LLM 아키텍처, 프론트엔드, PWA, 보안, 구현 순서). 모든 구현의 기준이 되는 단일 진실 소스(single source of truth).
- **`docs/기획서.md`** — 상위 기획서 (기능 개요, 페이지 목록, CBT적 역할, 사용자 흐름). 변경하지 않는 참고 문서.

### 스펙 유지보수 규칙 (필수)

코드 작업 시 아래 항목에 해당하는 변경이 발생하면, **반드시 `docs/spec.md`를 함께 업데이트**한다:

1. **데이터 모델 변경** — 엔티티 추가/수정/삭제, 컬럼 변경, 관계 변경
2. **API 엔드포인트 변경** — 새 엔드포인트 추가, 기존 엔드포인트 수정/삭제, Request/Response 스키마 변경
3. **프론트엔드 라우트 변경** — 새 페이지 추가, 라우트 경로 변경
4. **LLM 아키텍처 변경** — 프로바이더 추가, 시스템 프롬프트 변경, 컨텍스트 관리 방식 변경
5. **백그라운드 잡 변경** — 새 잡 추가, 기존 잡 수정/삭제, 워커 간 책임 변경
6. **의존성 변경** — 주요 패키지 추가/제거
7. **구현 순서 진행** — Phase 내 항목 완료 시 체크박스 업데이트 (`- [ ]` → `- [x]`)

스펙 업데이트 시 해당 섹션만 정확히 수정하고, 변경 사항을 커밋 메시지에 "update spec" 등으로 명시한다.
