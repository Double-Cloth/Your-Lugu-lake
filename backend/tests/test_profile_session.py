from http.cookies import SimpleCookie

from fastapi import Request, Response
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.api.auth import register, update_me
from app.api.deps import get_current_user
from app.core.config import settings
from app.db.base import Base
from app.schemas.auth import RegisterRequest, UserProfileUpdateRequest


def test_rename_refreshes_cookie_for_next_authenticated_request():
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        def authenticated(response):
            cookies = SimpleCookie()
            for value in response.headers.getlist("set-cookie"):
                cookies.load(value)
            key = settings.user_session_cookie_name
            header = f"{key}={cookies[key].value}".encode()
            return get_current_user(Request({"type": "http", "headers": [(b"cookie", header)]}), None, db)

        first = Response()
        register(RegisterRequest(username="traveller", password="lake-map"), first, db)
        user = authenticated(first)
        after_edit = Response()
        updated = update_me(UserProfileUpdateRequest(username="new-name"), after_edit, db, None, user)
        assert updated.username == "new-name"
        assert authenticated(after_edit).id == user.id
    engine.dispose()
