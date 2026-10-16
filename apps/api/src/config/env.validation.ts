import * as Joi from 'joi';

/** 서버 시작 시 .env 값을 검증합니다. 빠진 값이 있으면 바로 에러로 알려줍니다. */
export const envValidationSchema = Joi.object({
  PORT: Joi.number().default(3000),
  CORS_ORIGIN: Joi.string().default('*'),

  DATABASE_URL: Joi.string().uri().required(),
  REDIS_URL: Joi.string().uri().required(),
  DB_SYNC: Joi.boolean().default(false),

  JWT_ACCESS_SECRET: Joi.string().required(),
  JWT_REFRESH_SECRET: Joi.string().required(),
  JWT_ACCESS_TTL: Joi.string().default('1h'),
  JWT_REFRESH_TTL: Joi.string().default('14d'),

  TRANSCRIPT_ENC_KEY: Joi.string().base64().required(),

  AI_BASE_URL: Joi.string().uri().default('http://localhost:8000'),
  AI_MOCK: Joi.boolean().default(true),
  INTERNAL_API_KEY: Joi.string().required(),

  CHECKLIST_DUE_DAYS: Joi.number().min(0).default(14),
  SURVEY_REMIND_HOURS: Joi.number().min(0).default(24),
});
