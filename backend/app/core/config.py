from pathlib import Path
from urllib.parse import quote_plus

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Lugu Lake Guide API"
    app_env: str = "development"
    allowed_hosts: str = "*"
    database_url: str = ""
    db_host: str = "db"
    db_port: int = 5432
    postgres_db: str = "lugu_lake"
    postgres_user: str = "lugu"
    postgres_password: str = "lugu123"
    secret_key: str = "change-me"
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 60 * 24
    dashscope_api_key: str = ""
    dashscope_model: str = "qwen-plus"
    upload_dir: str = "uploads"
    knowledge_base_dir: str = ""
    cors_origins: str = "*"
    user_session_cookie_name: str = "lugu_user_session"
    admin_session_cookie_name: str = "lugu_admin_session"
    csrf_cookie_name: str = "lugu_csrf_token"
    csrf_header_name: str = "x-csrf-token"
    csrf_cookie_ttl_minutes: int = 60 * 24
    enforce_csrf: bool = True
    password_transport_encryption_enabled: bool = True
    password_transport_public_key_pem: str = ""
    password_transport_private_key_pem: str = ""
    password_transport_allow_plaintext_fallback: bool = True
    session_cookie_secure: bool = False
    session_cookie_samesite: str = "lax"
    session_cookie_domain: str = ""
    seed_admin_username: str = "admin"
    seed_admin_password: str = "admin123"

    @property
    def knowledge_base_path(self) -> Path:
        if self.knowledge_base_dir:
            return Path(self.knowledge_base_dir).resolve()
        project_path = Path(__file__).resolve().parents[3] / "knowledge-base"
        for candidate in (project_path, Path("/knowledge-base"), Path("/app/knowledge-base")):
            if candidate.is_dir():
                return candidate
        return project_path

    @property
    def resolved_database_url(self) -> str:
        # In deployment, empty env values should not override valid defaults.
        if self.database_url and self.database_url.strip():
            return self.database_url.strip()

        host = self.db_host.strip() if self.db_host else "db"
        port = self.db_port or 5432
        if host in {"db", "postgres", "postgresql"}:
            # Service-to-service traffic in compose network always uses container port.
            port = 5432
        db_name = self.postgres_db.strip() if self.postgres_db else "lugu_lake"
        user = quote_plus(self.postgres_user.strip() if self.postgres_user else "lugu")
        password = quote_plus(self.postgres_password.strip() if self.postgres_password else "")

        if password:
            return f"postgresql+psycopg://{user}:{password}@{host}:{port}/{db_name}"
        return f"postgresql+psycopg://{user}@{host}:{port}/{db_name}"


settings = Settings()
