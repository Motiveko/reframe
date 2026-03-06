import { singleton } from "tsyringe";
import { OAuth2Client } from "google-auth-library";
import { Controller } from "@api/decorators/controller";
import type { TypedRequest, TypedResponse } from "@api/types/express";
import { Config } from "@api/config/env";
import { ValidateBody } from "@api/decorators/request-validator";
import {
  JwtPayloadDto,
  LoginAppRequestDto,
  LoginAppResponseDto,
} from "@api/features/user/dto";
import { ValidationError } from "@api/errors/validation";
import { UserService } from "@api/features/user/service";
import { GoogleProfileDto } from "@api/features/user/google-profile-dto";
import { createToken } from "@api/lib/jwt";

const googleClient = new OAuth2Client(Config.GOOGLE_CLIENT_ID);

@singleton()
@Controller()
export class AuthController {
  constructor(private readonly userService: UserService) {}

  googleCallback(req: TypedRequest, res: TypedResponse) {
    const redirectUri = this.resolveRedirectUri(req);
    if (req.isAuthenticated()) {
      res.redirect(redirectUri);
    } else {
      res.redirect(`${redirectUri}/login`);
    }
  }

  @ValidateBody(LoginAppRequestDto)
  async googleOAuthApp(
    req: TypedRequest<LoginAppRequestDto>,
    res: TypedResponse<LoginAppResponseDto>
  ) {
    const { token, clientId } = req.body;
    const ticket = await googleClient.verifyIdToken({
      idToken: token,
      // TODO : 클라이언트마다 clientId가 다르기때문에 clientId를 요청측에서 보내도록 함. 클라이언트 타입을 받는게 맞을지는 고민 필요
      audience: clientId,
      // audience: Config.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    if (!payload) {
      throw new ValidationError("Invalid Google OAuth token");
    }

    const googleProfile = GoogleProfileDto.fromTokenPayload(payload);
    const user = await this.userService.findOrCreate(googleProfile);
    const jwtToken = createToken(JwtPayloadDto.fromEntity(user).toJSON());
    res.status(200).send({ accessToken: jwtToken });
  }

  logout(req: TypedRequest, res: TypedResponse) {
    req.logout(() => {
      res.send({ message: "ok" });
    });
  }

  /**
   * 세션에 저장된 redirectUri를 읽고, ALLOWED_ORIGINS에 포함되는지 검증한다.
   * 유효하지 않거나 없으면 ALLOWED_ORIGINS의 첫번째 origin을 기본값으로 사용한다.
   */
  private resolveRedirectUri(req: TypedRequest): string {
    const defaultOrigin = Config.ALLOWED_ORIGINS[0];
    const redirectUri = req.session?.redirectUri;
    if (redirectUri) {
      delete req.session.redirectUri;
      if (Config.ALLOWED_ORIGINS.includes(redirectUri)) {
        return redirectUri;
      }
    }
    return defaultOrigin;
  }
}
