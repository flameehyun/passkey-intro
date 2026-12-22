export type Env = {
  DB: D1Database;
  ASSETS: Fetcher;
  RP_ID: string;          // 패스키가 묶이는 도메인 (예: localhost, passkey-intro.<계정>.workers.dev)
  RP_NAME: string;
  ORIGIN: string;         // 서명 검증 때 기대하는 출처 (예: https://passkey-intro.<계정>.workers.dev)
  REGISTRATION_OPEN: string; // "true"일 때만 새 계정 가입을 받는다
  AUTH_RATE_LIMIT?: string;  // 인증 요청 1분 허용 횟수 (IP당)
};

export type SessionUser = {
  id: string; displayName: string; sessionExpiresAt: number; idHash: string;
  credentialId: string | null; lastSeenAt: number | null;
  createdAt: number; verifiedAt: number | null; // 세션을 연 시각, 마지막으로 지문·얼굴 확인을 한 시각
};

export type AppEnv = { Bindings: Env; Variables: { user: SessionUser } };
