import { toNumber } from "lodash";
import { singleton } from "tsyringe";
import { DataSource as TypeOrmDataSource } from "typeorm";
import { Config } from "@/config/env";

// TODO: Phase 1 완료 후 CBT 엔티티 추가
// import { UserProfile } from "@repo/entities/user-profile";
// import { UserSettings } from "@repo/entities/user-settings";
// import { UserStreak } from "@repo/entities/user-streak";
// import { MoodEntry } from "@repo/entities/mood-entry";
// import { ThoughtDiary } from "@repo/entities/thought-diary";
// import { Journal } from "@repo/entities/journal";
// import { DailyMission } from "@repo/entities/daily-mission";
// import { UserMissionAssignment } from "@repo/entities/user-mission-assignment";
// import { Badge } from "@repo/entities/badge";
// import { UserBadge } from "@repo/entities/user-badge";
// import { LlmUsage } from "@repo/entities/llm-usage";
// import { CopingToolUsage } from "@repo/entities/coping-tool-usage";
// import { UserContentProgress } from "@repo/entities/user-content-progress";

@singleton()
export class DataSource extends TypeOrmDataSource {
  constructor() {
    super({
      type: "postgres",
      username: Config.TYPEORM_USERNAME,
      password: Config.TYPEORM_PASSWORD,
      host: Config.TYPEORM_HOST,
      database: Config.TYPEORM_DATABASE,
      schema: Config.TYPEORM_SCHEMA,
      port: toNumber(Config.TYPEORM_PORT),
      entities: [
        // TODO: Phase 1 완료 후 CBT 엔티티 추가
      ],
      migrations: ["dist/migrations/**/*.js"],
      logging: ["error"],
      synchronize: Boolean(Config.TYPEORM_SYNCHRONIZE),
    });
  }
}
