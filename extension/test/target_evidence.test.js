"use strict";

// Sprint 14: målunderlaget måste följa med i jobbet. buildAnnotation är den enda
// platsen där målet paketeras för reläet — tappar den fälten får adaptern aldrig
// veta vilket avsnitt användaren pekade i.

const test = require("node:test");
const assert = require("node:assert/strict");

const ub = require("../src/lib");

function target(extra) {
  return Object.assign(
    {
      url: "https://example.test/tjanster",
      pageTitle: "Tjänster",
      elementType: "img",
      visibleText: "",
      selector: "main > img:nth-of-type(2)",
      domPath: "html/body/main/img[2]",
      rect: { x: 1, y: 2, width: 3, height: 4 },
      nearbyText: "Rubrik A",
    },
    extra || {}
  );
}

test("buildAnnotation skickar med elementets markup och avsnittet", () => {
  const ann = ub.buildAnnotation("Byt bilden", target({
    outerHTML: '<img src="small.jpg">',
    sectionHTML: "<section><h2>Rubrik A</h2></section>",
  }), "ann_1");

  assert.equal(ann.target.outerHTML, '<img src="small.jpg">');
  assert.equal(ann.target.sectionHTML, "<section><h2>Rubrik A</h2></section>");
});

test("målunderlaget kapas så jobbet inte växer", () => {
  const ann = ub.buildAnnotation("Byt bilden", target({
    outerHTML: "x".repeat(5000),
    sectionHTML: "y".repeat(9000),
  }), "ann_2");

  assert.equal(ann.target.outerHTML.length, 2000);
  assert.equal(ann.target.sectionHTML.length, 6000);
});

test("ett mål utan markup ger ett jobb som äldre adaptrar kan läsa", () => {
  const ann = ub.buildAnnotation("Byt rubriken", target({}), "ann_3");
  assert.equal(ann.target.outerHTML, undefined);
  assert.equal(ann.target.sectionHTML, undefined);
  assert.equal(ann.target.url, "https://example.test/tjanster");

  const job = ub.buildJob({ siteId: "site_alpha", deviceId: "dev_1" }, [ann], {});
  assert.equal(job.annotations.length, 1);
  assert.equal(job.annotations[0].target.selector, "main > img:nth-of-type(2)");
});
