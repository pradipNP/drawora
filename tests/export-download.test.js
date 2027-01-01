// Run with node --test tests/export-download.test.js. No browser or real downloads.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function setup() {
  const clicks = [];
  const pending = [];
  const links = new Set();
  const revoked = [];
  const window = {};
  const document = {
    body: {
      appendChild: (a) => links.add(a),
      removeChild: (a) => links.delete(a),
    },
    createElement: () => ({
      click() {
        if (this.download === "broken.pdf") throw new Error("click failed");
        clicks.push(this.download);
      },
      remove() { links.delete(this); },
    }),
  };
  const URL = {
    createObjectURL: (blob) => "blob:" + blob.id,
    revokeObjectURL: (url) => revoked.push(url),
  };
  const source = fs.readFileSync(path.join(__dirname, "../js/core/utils.js"), "utf8");
  vm.runInNewContext(source, { window, document, URL, setTimeout: (fn) => pending.push(fn) });
  return { download: window.Drawora.downloadFile, clicks, pending, links, revoked };
}

test("rapid PNG, PDF and SVG requests use one download link at a time", async () => {
  const { download, clicks, pending, links, revoked } = setup();
  const jobs = [
    download("data:image/png,example", "first.png"),
    download({ id: "pdf" }, "second.pdf"),
    download({ id: "svg" }, "third.svg"),
  ];
  const names = ["first.png", "second.pdf", "third.svg"];
  for (let i = 0; i < jobs.length; i++) {
    await new Promise(setImmediate);
    assert.deepEqual(clicks, names.slice(0, i + 1));
    assert.equal(links.size, 1);
    assert.equal(pending.length, 1);
    pending.shift()();
    await jobs[i];
  }
  assert.equal(links.size, 0);
  assert.deepEqual(revoked, ["blob:pdf", "blob:svg"]);
});

test("a failed click cleans up and does not block the next file", async () => {
  const { download, clicks, links, pending, revoked } = setup();
  const failed = download({ id: "bad" }, "broken.pdf");
  const next = download({ id: "good" }, "next.svg");
  await assert.rejects(failed, /click failed/);
  await new Promise(setImmediate);
  assert.deepEqual(clicks, ["next.svg"]);
  assert.deepEqual(revoked, ["blob:bad"]);
  assert.equal(links.size, 1);
  pending.shift()();
  await next;
  assert.equal(links.size, 0);
  assert.deepEqual(revoked, ["blob:bad", "blob:good"]);
});
