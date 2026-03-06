import { Worker, Job, Queue } from "bullmq";
import { singleton } from "tsyringe";
import { Config } from "@/config/env";
import logger from "@/lib/logger";
import { NotificationQueue } from "@/notification-queue";

/**
 * CBT 도메인 백그라운드 잡 타입.
 *
 * 스케줄링(Cron) 잡:
 * - daily-mission-assign: 매일 00:05 KST, 사용자별 3개 미션 자동 할당
 * - streak-calculate: 매일 00:10 KST, 전일 활동 기반 스트릭 계산
 * - llm-usage-aggregate: 매일 01:00 KST, 일별 LLM 사용량 집계
 *
 * 리마인더 스케줄링 잡 (→ notification-worker에 알림 위임):
 * - mood-reminder-check: 감정 기록 리마인더 대상자 확인 및 알림 발행
 * - journal-reminder-check: 일기 리마인더 대상자 확인 및 알림 발행
 * - mission-reminder-check: 미션 리마인더 대상자 확인 및 알림 발행
 *
 * 이벤트 트리거 잡:
 * - badge-check: API 이벤트(감정 기록, 일지 완성, 미션 완료 등) 시 배지 조건 확인
 * - incomplete-diary-notify: 사고 일지 작성 시작 후 24시간 미완성 시 알림
 */
export type CbtJobType =
  | "daily-mission-assign"
  | "streak-calculate"
  | "llm-usage-aggregate"
  | "mood-reminder-check"
  | "journal-reminder-check"
  | "mission-reminder-check"
  | "badge-check"
  | "incomplete-diary-notify";

export interface CbtJobData {
  type: CbtJobType;
  payload?: Record<string, any>;
  userId?: number;
  timestamp: Date;
}

@singleton()
export class CbtWorker {
  private worker: Worker;
  private queue: Queue;

  constructor(private notificationQueue: NotificationQueue) {}

  start(): void {
    logger.info({
      message: `Starting CBT worker for queue: ${Config.BULLMQ_QUEUE_NAME}`,
    });

    // Worker: 잡 소비
    this.worker = new Worker(
      Config.BULLMQ_QUEUE_NAME,
      async (job: Job<CbtJobData>) => {
        await this.processJob(job);
      },
      {
        connection: {
          host: Config.REDIS_HOST,
          port: Config.REDIS_PORT,
        },
        concurrency: 5,
      }
    );

    // Queue: 반복 잡 등록에 사용
    this.queue = new Queue(Config.BULLMQ_QUEUE_NAME, {
      connection: {
        host: Config.REDIS_HOST,
        port: Config.REDIS_PORT,
      },
    });

    this.registerRepeatableJobs();
    this.setupEventListeners();
  }

  /**
   * 크론 기반 반복 잡 등록.
   * BullMQ의 repeatable job 기능을 사용하여 스케줄링한다.
   */
  private async registerRepeatableJobs(): Promise<void> {
    // 매일 00:05 KST - 일일 미션 자동 할당
    await this.queue.upsertJobScheduler(
      "daily-mission-assign",
      { pattern: "5 0 * * *", tz: "Asia/Seoul" },
      {
        name: "daily-mission-assign",
        data: { type: "daily-mission-assign", timestamp: new Date() },
      }
    );

    // 매일 00:10 KST - 스트릭 계산
    await this.queue.upsertJobScheduler(
      "streak-calculate",
      { pattern: "10 0 * * *", tz: "Asia/Seoul" },
      {
        name: "streak-calculate",
        data: { type: "streak-calculate", timestamp: new Date() },
      }
    );

    // 매일 01:00 KST - LLM 사용량 집계
    await this.queue.upsertJobScheduler(
      "llm-usage-aggregate",
      { pattern: "0 1 * * *", tz: "Asia/Seoul" },
      {
        name: "llm-usage-aggregate",
        data: { type: "llm-usage-aggregate", timestamp: new Date() },
      }
    );

    // 매분 실행 - 리마인더 대상자 확인 (사용자별 설정 시간 비교)
    await this.queue.upsertJobScheduler(
      "mood-reminder-check",
      { pattern: "* * * * *", tz: "Asia/Seoul" },
      {
        name: "mood-reminder-check",
        data: { type: "mood-reminder-check", timestamp: new Date() },
      }
    );

    await this.queue.upsertJobScheduler(
      "journal-reminder-check",
      { pattern: "* * * * *", tz: "Asia/Seoul" },
      {
        name: "journal-reminder-check",
        data: { type: "journal-reminder-check", timestamp: new Date() },
      }
    );

    await this.queue.upsertJobScheduler(
      "mission-reminder-check",
      { pattern: "* * * * *", tz: "Asia/Seoul" },
      {
        name: "mission-reminder-check",
        data: { type: "mission-reminder-check", timestamp: new Date() },
      }
    );

    logger.info({ message: "Repeatable jobs registered" });
  }

  private async processJob(job: Job<CbtJobData>): Promise<void> {
    const jobName = job.name as CbtJobType;

    logger.info({
      message: `Processing job: ${jobName}`,
      jobId: job.id,
      data: job.data,
    });

    try {
      switch (jobName) {
        case "daily-mission-assign":
          await this.handleDailyMissionAssign();
          break;
        case "streak-calculate":
          await this.handleStreakCalculate();
          break;
        case "llm-usage-aggregate":
          await this.handleLlmUsageAggregate();
          break;
        case "mood-reminder-check":
          await this.handleMoodReminderCheck();
          break;
        case "journal-reminder-check":
          await this.handleJournalReminderCheck();
          break;
        case "mission-reminder-check":
          await this.handleMissionReminderCheck();
          break;
        case "badge-check":
          await this.handleBadgeCheck(job.data);
          break;
        case "incomplete-diary-notify":
          await this.handleIncompleteDiaryNotify(job.data);
          break;
        default:
          logger.warn({ message: `Unknown job type: ${jobName}` });
      }

      logger.info({
        message: `Successfully processed job: ${jobName}`,
        jobId: job.id,
      });
    } catch (error) {
      logger.error({
        message: `Failed to process job: ${jobName}`,
        jobId: job.id,
        error,
      });
      throw error;
    }
  }

  // ─── 스케줄링 잡 핸들러 ───────────────────────────

  private async handleDailyMissionAssign(): Promise<void> {
    // TODO: Phase 7에서 구현
    // 1. 온보딩 완료된 모든 사용자 조회
    // 2. 사용자별 primaryConcerns 기반으로 미션 3개 선택 (easy 1, medium 1, hard/medium 1)
    // 3. 최근 7일 내 할당된 미션 제외
    // 4. UserMissionAssignment 생성
    logger.info({ message: "daily-mission-assign: not yet implemented" });
  }

  private async handleStreakCalculate(): Promise<void> {
    // TODO: Phase 8에서 구현
    // 1. 모든 사용자의 전일 활동 확인 (MoodEntry, Journal, ThoughtDiary)
    // 2. 활동 있으면 currentStreak++, 없으면 currentStreak = 0
    // 3. longestStreak 업데이트
    // 4. 스트릭 끊김 위험 시 알림 → notificationQueue
    logger.info({ message: "streak-calculate: not yet implemented" });
  }

  private async handleLlmUsageAggregate(): Promise<void> {
    // TODO: Phase 9에서 구현
    // 1. 전일 LlmUsage 레코드 집계
    // 2. 일별 요약 저장
    logger.info({ message: "llm-usage-aggregate: not yet implemented" });
  }

  // ─── 리마인더 잡 핸들러 ───────────────────────────

  private async handleMoodReminderCheck(): Promise<void> {
    // TODO: Phase 9에서 구현
    // 1. UserSettings에서 moodReminderEnabled=true인 사용자 조회
    // 2. 현재 시간(분 단위)이 moodReminderTime과 일치하는 사용자 필터
    // 3. 오늘 이미 기록한 사용자 제외
    // 4. notificationQueue에 알림 이벤트 발행
    logger.info({ message: "mood-reminder-check: not yet implemented" });
  }

  private async handleJournalReminderCheck(): Promise<void> {
    // TODO: Phase 9에서 구현
    logger.info({ message: "journal-reminder-check: not yet implemented" });
  }

  private async handleMissionReminderCheck(): Promise<void> {
    // TODO: Phase 9에서 구현
    // 미완료 미션이 있는 사용자에게만 알림
    logger.info({ message: "mission-reminder-check: not yet implemented" });
  }

  // ─── 이벤트 트리거 잡 핸들러 ──────────────────────

  private async handleBadgeCheck(data: CbtJobData): Promise<void> {
    // TODO: Phase 8에서 구현
    // 1. 트리거 이벤트에 따라 관련 Badge 조건 조회
    // 2. 사용자 데이터와 조건 매칭
    // 3. 조건 충족 시 UserBadge 생성
    // 4. 축하 알림 → notificationQueue
    logger.info({ message: "badge-check: not yet implemented" });
  }

  private async handleIncompleteDiaryNotify(data: CbtJobData): Promise<void> {
    // TODO: Phase 9에서 구현
    // 1. 해당 사고 일지가 아직 미완성인지 확인
    // 2. 미완성이면 notificationQueue에 알림 이벤트 발행
    logger.info({ message: "incomplete-diary-notify: not yet implemented" });
  }

  // ─── Worker 이벤트 ────────────────────────────────

  private setupEventListeners(): void {
    this.worker.on("completed", (job) => {
      logger.info({
        message: "Job completed",
        jobId: job.id,
        jobName: job.name,
      });
    });

    this.worker.on("failed", (job, err) => {
      logger.error({
        message: "Job failed",
        jobId: job?.id,
        jobName: job?.name,
        error: err,
      });
    });

    this.worker.on("error", (err) => {
      logger.error({
        message: "Worker error",
        error: err,
      });
    });
  }

  async close(): Promise<void> {
    await this.worker.close();
    await this.queue.close();
    await this.notificationQueue.close();
  }
}
