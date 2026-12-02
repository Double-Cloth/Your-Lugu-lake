"""用仓库原图和霞鹜文楷生成首页资源。只在更换封面或标题时运行。"""

from pathlib import Path
from tempfile import TemporaryDirectory

from fontTools import subset
from fontTools.merge import Merger
from fontTools.ttLib import TTFont
from PIL import Image

FRONTEND = Path(__file__).resolve().parents[1]
PUBLIC = FRONTEND / "public"
PHOTOS = FRONTEND.parent / "knowledge-base" / "locations"
COVER_TEXT = "泸沽湖遇见环湖精选里格半岛走婚桥小落水村出行服务湖区概览摩梭文化生态手记行程规划"


def prepare_photos():
    with Image.open(PUBLIC / "images/lugu-hero.png") as image:
        original = image.convert("RGBA").convert("RGB")
        for width in (800, 1680):
            resized = original.copy()
            resized.thumbnail((width, original.height))
            resized.save(PUBLIC / f"images/lugu-sunset-{width}.webp", quality=85, method=6)
    for slug in ("lige-peninsula", "zouhun-bridge", "xiaoluoshui-village"):
        with Image.open(PHOTOS / slug / "images/1.jpeg") as image:
            image.convert("RGB").save(PUBLIC / f"images/{slug}-cover.webp", quality=82, method=6)
    with Image.open(PUBLIC / "icon.png") as image:
        icon = image.convert("RGBA")
        icon.thumbnail((64, 64))
        icon.save(PUBLIC / "images/lugu-icon.png", optimize=True)


def prepare_cover_font():
    remaining = set(map(ord, COVER_TEXT))
    source = FRONTEND / "node_modules/lxgw-wenkai-webfont"
    with TemporaryDirectory() as directory:
        fragments = []
        for path in sorted(source.rglob("lxgwwenkai-regular-subset-*.woff2")):
            with TTFont(path, recalcTimestamp=False) as font:
                covered = remaining.intersection(font.getBestCmap())
                if not covered:
                    continue
                remaining.difference_update(covered)
                options = subset.Options()
                options.layout_features = []
                options.drop_tables += ["GSUB", "GPOS", "GDEF", "FFTM", "feat", "morx"]
                subsetter = subset.Subsetter(options=options)
                subsetter.populate(unicodes=covered)
                subsetter.subset(font)
                font.flavor = None
                fragment = Path(directory) / f"{len(fragments)}.ttf"
                font.save(fragment)
                fragments.append(str(fragment))
        if remaining:
            raise ValueError("缺少字形，请确认已运行 npm ci 并检查标题用字：" + "".join(map(chr, sorted(remaining))))
        merged = Merger().merge(fragments)
        # 衍生字体使用独立名称，许可证随字体发布。
        for name in merged["name"].names:
            if name.nameID in (1, 3, 4, 6, 16):
                name.string = ("LuguCover" if name.nameID == 6 else "Lugu Cover").encode(name.getEncoding())
        merged.recalcTimestamp = False
        merged.flavor = "woff2"
        merged.save(PUBLIC / "fonts/lugu-cover.woff2")


if __name__ == "__main__":
    prepare_photos()
    prepare_cover_font()
