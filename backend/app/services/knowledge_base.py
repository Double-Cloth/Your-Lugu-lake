import json
import re
from pathlib import Path
from tempfile import NamedTemporaryFile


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
