import json
import re
from pathlib import Path
from tempfile import NamedTemporaryFile

from sqlalchemy import text, update
from sqlalchemy.orm import Session

from app.models.location import Location


def location_directory(root: Path, slug: str) -> Path:
    """限定索引及管理操作使用的景点目录。"""
    if not isinstance(slug, str) or not re.fullmatch(r"[\w-]+", slug):
        raise ValueError("景点标识无效")
    parent = (root / "locations").resolve()
    target = parent / slug
    if target.is_symlink() or target.resolve().parent != parent:
        raise ValueError("景点目录无效")
    return target


def write_json_atomically(target: Path, data: dict) -> None:
    """写完临时文件再原子替换，避免读者遇到截断的 JSON。"""
    handle = NamedTemporaryFile(mode="w", encoding="utf-8", dir=target.parent, delete=False)
    temp = Path(handle.name)
    try:
        with handle:
            json.dump(data, handle, ensure_ascii=False, indent=2)
        temp.chmod((target.stat().st_mode & 0o777) if target.exists() else 0o644)
        temp.replace(target)
    finally:
        temp.unlink(missing_ok=True)


def read_location_index(path: Path) -> dict:
    if not path.exists():
        return {"version": "1.0.0", "locations": []}
    with path.open(encoding="utf-8") as source:
        data = json.load(source)
    if not isinstance(data, dict) or not isinstance(data.get("locations"), list):
        raise ValueError("景点索引格式有误")
    return data


def lock_location_index(db: Session) -> None:
    """让共享同一数据库的管理进程按顺序修改知识库目录，事务结束时自动释放。"""
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(hashtext('lugu:locations:index'))"))
    else:
        # SQLite 的写事务已具备数据库级互斥；空更新只申请写锁。
        db.execute(update(Location).where(False).values(name=Location.name))
