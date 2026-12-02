from io import BytesIO
import json

from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session
from starlette.datastructures import UploadFile

from app.api import admin
from app.core.config import settings
from app.db.base import Base
from app.models.footprint import Footprint
from app.models.location import Location
from app.models.user import User


def test_import_reuses_indexed_location_and_preserves_damaged_index(tmp_path, monkeypatch):
    monkeypatch.setattr(admin, "KB_PATH", tmp_path)
    monkeypatch.setattr(settings, "dashscope_api_key", "")
    (tmp_path / "locations").mkdir()
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        def import_location():
            upload = UploadFile(BytesIO("# 里格半岛\n".encode()), filename="景点.md")
            return admin.import_locations_from_file(upload, db)["results"][0]["success"]

        assert import_location()
        index = tmp_path / "locations" / "index.json"
        item = json.loads(index.read_text(encoding="utf8"))["locations"][0]
        assert import_location()
        info = tmp_path / "locations" / item["slug"] / "info.json"
        assert json.loads(info.read_text(encoding="utf8"))["id"] == item["id"]
        assert json.loads(index.read_text(encoding="utf8"))["locations"] == [item]

        index.write_text("{", encoding="utf8")
        assert not import_location()
        assert index.read_text(encoding="utf8") == "{"
    engine.dispose()


def test_visitor_summary_queries_do_not_grow_with_page_size():
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        db.add_all(User(id=i, username=f"visitor{i}", password_hash="unused") for i in range(1, 11))
        db.add(Location(id=1, name="里格半岛", description="", latitude=27.7, longitude=100.8))
        db.commit()
        db.add_all(Footprint(user_id=1, location_id=1, gps_lat=27.7, gps_lon=100.8) for _ in range(3))
        db.commit()
        statements = []
        event.listen(engine, "before_cursor_execute", lambda *args: statements.append(args[2]))
        result = admin.list_users(1, 10, "", "", db)
        assert len(statements) == 3
        assert result["total"] == 10
        active = next(user for user in result["data"] if user["id"] == 1)
        assert (active["total_footprints"], active["total_locations_visited"], active["checkins_last_7_days"]) == (3, 1, 3)
        assert next(user for user in result["data"] if user["id"] == 2)["last_checkin"] is None

        statements.clear()
        detail = admin.get_user_detail(1, db)
        assert len(statements) == 2
        assert detail["total_footprints"] == 3
        assert all(row["location_name"] == "里格半岛" for row in detail["footprints"])
    engine.dispose()
