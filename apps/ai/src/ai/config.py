from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """.env 파일의 값을 읽어 오는 설정 객체. 변수 이름은 대문자 .env 키와 자동으로 연결된다."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    stt_model: str = "large-v3-turbo"
    stt_device: str = "cuda"
    stt_compute_type: str = "int8_float16"
    stt_language: str = "ko"

    # 백엔드 연동 (값은 백엔드 .env 와 같아야 함)
    internal_api_key: str = "change-me-internal"
    backend_url: str = "http://localhost:3000"

    # 화상 통화 소리 받기: 백엔드 mediasoup 이 이 IP · 포트로 RTP(Opus)를 보낸다
    stt_listen_ip: str = "127.0.0.1"  # 백엔드가 다른 컴퓨터면 이 컴퓨터의 IP
    stt_port_base: int = 5004
    stt_port_count: int = 50
    # 통화 중 녹음 파일을 잠깐 두는 곳 (인식이 끝나면 바로 삭제, 서버 재시작 때 남은 것도 삭제)
    stt_audio_dir: str = "/tmp/carpuling-stt"

    # 하차 후 분석 (요약 · 체크리스트 · 발화 구체도)
    analysis_fake: bool = False  # True 면 Jev · Mi:dm 없이 가짜 결과 (GPU · API 키 없이 개발할 때)
    summary_model: str = "K-intelligence/Midm-2.0-Mini-Instruct"
    summary_device: str = "cuda"
    jev_api_key: str = ""
    jev_model: str = "jev-1.14.0"  # 버전 고정: 바꾸면 이전 세션과 구체도 성장 비교가 안 됨


settings = Settings()
