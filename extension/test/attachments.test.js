// Bilagehjälparna: format, storlek, gränser och vad som följer med i kön.
const test = require("node:test");
const assert = require("node:assert");
const att = require("../src/attachments.js");
const q = require("../src/queue.js");
const session = require("../src/session.js");

test("formatOf känner igen alla sex format på filnamnet", () => {
  const cases = [
    ["bild.jpg", "", "JPEG"],
    ["bild.JPEG", "", "JPEG"],
    ["bild.png", "", "PNG"],
    ["bild.webp", "", "WebP"],
    ["bild.avif", "", "AVIF"],
    ["bild.jxl", "", "JPEG XL"],
    ["bild.gif", "", "GIF"],
  ];
  for (const [name, type, label] of cases) {
    const f = att.formatOf(name, type);
    assert.ok(f, name + " borde kännas igen");
    assert.equal(f.label, label, name);
  }
});

test("formatOf faller tillbaka på MIME när namnet inte säger något", () => {
  // En .jxl rapporteras ofta utan typ i Chrome; en fil utan ändelse kan ändå ha rätt typ.
  assert.equal(att.formatOf("bild", "image/jxl").label, "JPEG XL");
  assert.equal(att.formatOf("bild", "image/avif").label, "AVIF");
});

test("formatOf avvisar allt annat", () => {
  assert.equal(att.formatOf("bild.bmp", "image/bmp"), null);
  assert.equal(att.formatOf("dokument.pdf", "application/pdf"), null);
  assert.equal(att.formatOf("", ""), null);
});

test("humanSize är läsbart i båda ändar", () => {
  assert.equal(att.humanSize(0), "0 B");
  assert.equal(att.humanSize(900), "900 B");
  assert.equal(att.humanSize(2048), "2.0 kB");
  assert.equal(att.humanSize(3 * 1024 * 1024), "3.0 MB");
});

test("validate speglar Relayns gränser", () => {
  const ok = att.validate({ name: "a.png", type: "image/png", size: 1024 }, 0);
  assert.equal(ok.ok, true);
  assert.equal(ok.format.label, "PNG");

  assert.equal(att.validate({ name: "a.bmp", type: "", size: 10 }, 0).error, "unsupported_format");
  assert.equal(att.validate({ name: "a.png", type: "image/png", size: att.MAX_BYTES + 1 }, 0).error, "too_large");
  assert.equal(att.validate({ name: "a.png", type: "image/png", size: 10 }, att.MAX_FILES).error, "too_many");
});

test("metadata bär namn, format och storlek men aldrig byten", () => {
  const meta = att.metadata({ name: "Solnedgång.JPG", type: "image/jpeg", size: 4096 }, "img_1");
  assert.deepEqual(
    Object.keys(meta).sort(),
    ["format", "localId", "name", "size", "type"].sort()
  );
  assert.equal(meta.localId, "img_1");
  assert.equal(meta.format, "JPEG");
  assert.equal(meta.size, 4096);
});

test("refs skickar bara uppladdade bilder, med digest", () => {
  const list = [
    { localId: "img_1", name: "a.png", size: 10, attachmentId: "att_1", sha256: "aa", contentType: "image/png", bytes: 10 },
    { localId: "img_2", name: "b.png", size: 20 },
  ];
  const refs = att.refs(list);
  assert.equal(refs.length, 1);
  assert.deepEqual(refs[0], {
    attachmentId: "att_1",
    name: "a.png",
    contentType: "image/png",
    bytes: 10,
    sha256: "aa",
    role: "publish",
  });
  assert.equal(att.pending(list).length, 1);
  assert.equal(att.allUploaded(list), false);
  assert.equal(att.allUploaded([list[0]]), true);
});

test("en bild på ett bildmål publiceras, annars är den referens", () => {
  assert.equal(att.defaultRoleFor("IMG"), "publish");
  assert.equal(att.defaultRoleFor("img"), "publish");
  assert.equal(att.defaultRoleFor("h2"), "reference");
  assert.equal(att.defaultRoleFor("p"), "reference");
  assert.equal(att.defaultRoleFor(""), "reference");
  assert.equal(att.defaultRoleFor(undefined), "reference");
});

test("rollen följer med i referensen och kan bytas", () => {
  let list = [{ localId: "img_1", name: "a.png", attachmentId: "att_1", role: "reference" }];
  assert.equal(att.refs(list)[0].role, "reference");
  list = att.setRole(list, "img_1", att.ROLE_PUBLISH);
  assert.equal(att.refs(list)[0].role, "publish");
  // Utan roll betyder publicering: det är vad alla jobb före fältet gjorde.
  assert.equal(att.refs([{ localId: "img_2", attachmentId: "att_2" }])[0].role, "publish");
  // setRole rör bara den bilden.
  const two = att.setRole(
    [{ localId: "a", attachmentId: "att_1" }, { localId: "b", attachmentId: "att_2" }],
    "a",
    att.ROLE_REFERENCE
  );
  assert.equal(att.roleOf(two[0]), "reference");
  assert.equal(att.roleOf(two[1]), "publish");
});

test("withFile och withoutFile rör bara den bilden", () => {
  let list = att.withFile([], { localId: "img_1", name: "a.png" });
  list = att.withFile(list, { localId: "img_2", name: "b.png" });
  assert.equal(list.length, 2);
  list = att.withFile(list, { localId: "img_1", name: "a-ny.png" });
  assert.equal(list.length, 2);
  assert.equal(att.findByLocalId(list, "img_1").name, "a-ny.png");
  list = att.withoutFile(list, "img_1");
  assert.equal(list.length, 1);
  assert.equal(att.findByLocalId(list, "img_1"), null);
});

test("describe säger antal och storlek", () => {
  assert.equal(att.describe([]), "");
  assert.equal(att.describe([{ size: 1024 }]), "1 image · 1.0 kB");
  assert.equal(att.describe([{ size: 1024 }, { size: 1024 }]), "2 images · 2.0 kB");
});

test("kön behåller bilagereferenserna och tappar inget annat", () => {
  const queue = [
    {
      annotationId: "ann_1",
      instruction: "byt bild",
      target: { url: "https://example.test/" },
      attachments: [
        { localId: "img_1", name: "a.png", size: 10, format: "PNG", sha256: "aa", attachmentId: "att_1" },
      ],
    },
  ];
  const out = q.serialize(queue);
  assert.equal(out[0].attachments.length, 1);
  assert.equal(out[0].attachments[0].attachmentId, "att_1");
  assert.equal(out[0].attachments[0].localId, "img_1");
});

test("en annotation utan bilagor får inget attachments-fält", () => {
  const out = q.serialize([{ annotationId: "ann_1", instruction: "x", target: {}, attachments: [] }]);
  assert.equal(out[0].attachments, undefined);
});

test("sessionen behåller bilagorna genom normalisering", () => {
  const s = session.withAnnotations(session.empty(), [
    {
      annotationId: "ann_1",
      instruction: "byt bild",
      target: { url: "https://example.test/" },
      attachments: [{ localId: "img_1", name: "a.png", size: 10, sha256: "aa" }],
    },
  ]);
  const again = session.normalize(JSON.parse(JSON.stringify(s)));
  assert.equal(again.annotations.length, 1);
  assert.equal(again.annotations[0].attachments.length, 1);
  assert.equal(again.annotations[0].attachments[0].sha256, "aa");
});

test("bilagor utan localId filtreras bort", () => {
  const s = session.withAnnotations(session.empty(), [
    {
      annotationId: "ann_1",
      instruction: "x",
      target: {},
      attachments: [{ name: "trasig.png" }, { localId: "img_9", name: "ok.png", size: 1 }],
    },
  ]);
  assert.equal(s.annotations[0].attachments.length, 1);
  assert.equal(s.annotations[0].attachments[0].localId, "img_9");
});
