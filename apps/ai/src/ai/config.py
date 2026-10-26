from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """.env 파일의 값을 읽어 오는 설정 객체. 변수 이름은 대문자 .env 키와 자동으로 연결된다."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    stt_model: str = "large-v3-turbo"
    stt_device: str = "cuda"
    stt_compute_type: str = "int8_float16"
    stt_language: str = "ko"


settings = Settings()
