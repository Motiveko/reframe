import passport from "passport";
import type { Profile } from "passport-google-oauth20";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import type { RequestHandler } from "express";
import { Config } from "@api/config/env";
import { container } from "@api/container";
import { UserService } from "@api/features/user/service";
import { GoogleProfileDto } from "@api/features/user/google-profile-dto";
import { UserDto } from "@api/features/user/dto";

let isConfigured = false;

/**
 * Passport를 설정합니다.
 * DI 컨테이너가 초기화된 후에 호출되어야 합니다.
 */
export const configurePassport = () => {
  if (isConfigured) return;

  const userService = container.resolve(UserService);

  passport.use(
    new GoogleStrategy(
      {
        clientID: Config.GOOGLE_CLIENT_ID,
        clientSecret: Config.GOOGLE_CLIENT_SECRET,
        callbackURL: Config.GOOGLE_CALLBACK_URL,
      },
      async (accessToken, refreshToken, profile: Profile, done) => {
        try {
          // DB에서 사용자 찾거나 생성
          // TODO : auth provider 정보 저장
          const user = await userService.findOrCreate(
            GoogleProfileDto.fromProfile(profile)
          );
          done(null, UserDto.fromEntity(user));
        } catch (error) {
          done(error);
        }
      }
    )
  );

  passport.serializeUser((user, done) => {
    // user 객체를 세션에 저장 (DB 재조회 방지)
    // express-session이 JSON 직렬화하므로 plain object로 저장됨
    done(null, user);
  });

  passport.deserializeUser((sessionUser: Express.User, done) => {
    // 세션에 저장된 user 정보를 그대로 사용 (DB 조회 없음)
    done(null, sessionUser);
  });

  isConfigured = true;
};

export const passportMiddleware = passport.initialize();
export const passportSession = passport.session();

/**
 * Google OAuth 로그인 시작 핸들러.
 * 클라이언트가 redirect_uri 쿼리 파라미터로 로그인 후 리디렉트할 URL을 지정할 수 있다.
 * redirect_uri는 세션에 저장되어 콜백에서 사용된다.
 */
export const googleLoginHandler: RequestHandler = (req, res, next) => {
  const redirectUri = req.query.redirect_uri as string | undefined;
  if (redirectUri) {
    req.session.redirectUri = redirectUri;
  }
  passport.authenticate("google", { scope: ["email", "profile"] })(
    req,
    res,
    next,
  );
};

/**
 * Google OAuth 콜백 인증 핸들러.
 * successRedirect/failureRedirect 없이 인증만 수행하고 next()를 호출한다.
 * 리디렉트는 후속 컨트롤러(AuthController.googleCallback)에서 처리한다.
 */
export const googleCallbackAuthenticate: RequestHandler = (req, res, next) => {
  passport.authenticate(
    "google",
    (err: Error | null, user: Express.User | false) => {
      if (err) return next(err);
      if (!user) return next();
      req.logIn(user, (loginErr) => {
        if (loginErr) return next(loginErr);
        next();
      });
    },
  )(req, res, next);
};
