import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { test } from "node:test";

const site = new URL("../dist/", import.meta.url);
const published = new URL("knowledge-base/", site);
const source = new URL("../../knowledge-base/", import.meta.url);

async function json(url) {
  return JSON.parse(await readFile(url, "utf8"));
}

test("生产景点目录包含源索引、详情和照片", async () => {
  const filename = "locations/index.json";
  const expected = await json(new URL(filename, source));
  const actual = await json(new URL(filename, published));
  assert.deepEqual(actual.locations.map(({ slug }) => slug), expected.locations.map(({ slug }) => slug));
  for (const item of actual.locations) {
    const folder = new URL(`locations/${item.slug}/`, published);
    const info = await json(new URL("info.json", folder));
    assert.equal(item.description, info.description, item.slug);
    for (const file of info.images?.files || []) {
      const photo = new URL((info.images.basePath || "images/").replace(/\/?$/, "/") + file, folder);
      assert.ok((await stat(photo)).size > 0, photo.pathname);
    }
  }
});

test("专题封面和生态模块可从静态构建读取", async () => {
  const pages = new URL("common/pages/", published);
  const index = await json(new URL("index.json", pages));
  for (const item of index.pages) {
    const page = await json(new URL(item.file, pages));
    assert.equal(page.slug, item.slug);
    if (page.coverImage) {
      assert.ok(page.coverImage.startsWith("/knowledge-base/"), page.coverImage);
      assert.ok((await stat(new URL(page.coverImage.slice(1), site))).size > 0, page.coverImage);
    }
    for (const file of Object.values(page.moduleFiles || {})) {
      await json(new URL(file, pages));
    }
  }
});
