import cors from "cors";
import { Config } from "@api/config/env";

export const corsMiddleware = cors({
  origin: (origin, callback) => {
    // origin이 없는 요청(서버간 통신, curl 등)은 허용
    if (!origin || Config.ALLOWED_ORIGINS.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error(`Origin ${origin} is not allowed by CORS`));
    }
  },
  credentials: true,
});
