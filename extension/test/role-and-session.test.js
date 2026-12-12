"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");

const queue = require("../src/queue.js");
const session = require("../src/session.js");
const att = require("../src/attachments.js");
const writerMod = require("../src/session-writer.js");

test("queue.serialize and session.withAnnotations preserve attachment role (publish & reference)", () => {
  const ann = {
    annotationId: "ann_1",
    instruction: "Verify copy against screenshot and replace hero photo",
    target: { url: "https://staging.example.com/", elementType: "heading" },
    attachments: [
      { localId: "img_1", name: "mockup.png", size: 1200, type: "image/png", role: "reference" },
      { localId: "img_2", name: "hero.jpg", size: 3400, type: "image/jpeg", role: "publish" },
    ],
  };

  const serialized = queue.serialize([ann]);
  assert.equal(serialized[0].attachments[0].role, "reference");
  assert.equal(serialized[0].attachments[1].role, "publish");

  const empty = session.empty({ siteId: "https://annotate.example.com|site_1", pageId: "https://staging.example.com/" });
  const saved = session.withAnnotations(empty, serialized);
  assert.equal(saved.annotations[0].attachments[0].role, "reference");
  assert.equal(saved.annotations[0].attachments[1].role, "publish");

  const toggled = att.setRole(saved.annotations[0].attachments, "img_2", "reference");
  assert.equal(toggled[1].role, "reference");
});

test("session tombstones and serialized sessionWriter keep deletions durable across concurrent writes", async () => {
  const db = {};
  const writer = writerMod.createWriter({
    session: session,
    read: async (k) => db[k],
    write: async (k, doc) => { db[k] = doc; },
  });

  const key = session.storageKey("conn1", "https://staging.example.com/");
  let doc = session.empty({ siteId: "conn1", pageId: "https://staging.example.com/" });
  doc = session.withAnnotations(doc, [
    { annotationId: "a1", instruction: "First", target: { url: "https://staging.example.com/" } },
    { annotationId: "a2", instruction: "Second", target: { url: "https://staging.example.com/" } },
  ]);
  await writer.submit(key, doc);

  const staleCopy = JSON.parse(JSON.stringify(db[key]));
  const deleted = session.removeAnnotation(db[key], "a1");
  await writer.submit(key, deleted);
  // Stale tab writes back old copy -> tombstone wins, a1 stays deleted!
  const merged = await writer.submit(key, staleCopy);
  assert.deepEqual(
    merged.session.annotations.map((a) => a.annotationId),
    ["a2"]
  );
});

test("queue.pageId strips tracking params but keeps SPA hash routes", () => {
  assert.equal(
    queue.pageId("https://demo.example.com/about?utm_source=x&fbclid=y#section"),
    "https://demo.example.com/about"
  );
  assert.equal(
    queue.pageId("https://demo.example.com/app#/settings?tab=1"),
    "https://demo.example.com/app#/settings?tab=1"
  );
});
