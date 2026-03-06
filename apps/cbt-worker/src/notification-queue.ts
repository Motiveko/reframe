import { Queue } from "bullmq";
import { singleton } from "tsyringe";
import { Config } from "@/config/env";
import logger from "@/lib/logger";

export interface NotificationJobData {
  userId: number;
  title: string;
  body: string;
  icon?: string;
  data?: Record<string, unknown>;
}

/**
 * notification-worker가 소비하는 큐에 알림 이벤트를 발행한다.
 * cbt-worker가 리마인더/배지 등의 알림이 필요할 때 이 큐를 통해
 * notification-worker에 알림 전송을 위임한다.
 */
@singleton()
export class NotificationQueue {
  private queue: Queue;

  constructor() {
    this.queue = new Queue(Config.NOTIFICATION_QUEUE_NAME, {
      connection: {
        host: Config.REDIS_HOST,
        port: Config.REDIS_PORT,
      },
    });
  }

  async enqueueNotification(
    jobName: string,
    data: NotificationJobData
  ): Promise<void> {
    await this.queue.add(jobName, {
      type: jobName,
      aggregateType: "notification",
      aggregateId: data.userId,
      payload: data,
      userId: data.userId,
      timestamp: new Date(),
    });

    logger.info({
      message: `Enqueued notification: ${jobName}`,
      userId: data.userId,
    });
  }

  async close(): Promise<void> {
    await this.queue.close();
  }
}
