from io import BytesIO

import pytest
from fastapi import HTTPException
from PIL import Image
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from starlette.datastructures import UploadFile

from app.api.footprints import create_footprint
from app.api.tracking import get_my_tracking_state, update_my_tracking_state
from app.core.config import settings
from app.db.base import Base
from app.models.footprint import Footprint
from app.models.location import Location
from app.models.user import User
from app.models.user_tracking_state import UserTrackingState
from app.schemas.tracking import TrackingPoint, TrackingStateUpdateRequest


@pytest.fixture
def session(tmp_path):
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        db.add_all([
            User(id=1, username="test", password_hash="unused"),
            Location(id=1, name="里格半岛", description="", latitude=27.7, longitude=100.8),
        ])
        db.commit()
        yield db
    engine.dispose()


def test_tracking_first_read_is_empty_and_does_not_write(session):
    user = session.get(User, 1)
    initial = get_my_tracking_state(session, user)
    assert initial.updated_at is None
    assert session.query(UserTrackingState).count() == 0

    first = TrackingPoint(lat=0, lon=0, t=1)
    second = TrackingPoint(lat=27.7, lon=100.8, t=2)
    for points in ([first], [first, second]):
        update_my_tracking_state(TrackingStateUpdateRequest(track_points=points), session, user)
    assert get_my_tracking_state(session, user).track_points == [first, second]
    assert session.query(UserTrackingState).count() == 1


def test_tracking_reset_clears_explicitly_empty_gps(session):
    user = session.get(User, 1)
    saved = {"lat": "27.7", "lon": "100.8"}
    empty = {"lat": "", "lon": ""}
    for payload, expected in [
        ({"gps": saved}, saved),
        ({"gps": empty}, saved),
        ({"replace_track_points": True}, saved),
        ({"replace_track_points": True, "gps": empty}, empty),
    ]:
        result = update_my_tracking_state(TrackingStateUpdateRequest(**payload), session, user)
        assert result.gps.model_dump() == expected
    assert get_my_tracking_state(session, user).gps.model_dump() == empty


def test_checkin_photo_failure_keeps_database_and_uploads_in_sync(session, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "upload_dir", str(tmp_path))
    user = session.get(User, 1)
    photo = BytesIO()
    Image.new("RGB", (2, 2)).save(photo, "JPEG")

    def save_photos(files):
        return create_footprint(location_id=1, gps_lat=None, gps_lon=None, mood_text="湖边散步",
                                qr_content=None, photo=None, photos=files, db=session, user=user)

    with pytest.raises(HTTPException) as error:
        save_photos([UploadFile(photo, filename="photo.jpg"),
                     UploadFile(BytesIO(b""), filename="empty.jpg")])
    assert error.value.status_code == 422
    assert not list(tmp_path.iterdir())
    assert session.query(Footprint).count() == 0

    record = save_photos([UploadFile(photo, filename="old-camera-name")])
    assert record["photo_url"].endswith(".jpg")
    assert len(list(tmp_path.iterdir())) == 1
    assert session.query(Footprint).count() == 1
