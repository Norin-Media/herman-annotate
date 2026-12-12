// Herman Annotate Extension — element picker & rich DOM target capture.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.HermanPicker = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function elementTypeOf(el) {
    if (!el || !el.tagName) return "element";
    const tag = el.tagName.toLowerCase();
    if (/^h[1-6]$/.test(tag)) return "heading";
    if (tag === "img" || tag === "picture" || tag === "svg") return "img";
    if (tag === "a") return "link";
    if (tag === "button" || el.getAttribute("role") === "button") return "button";
    if (tag === "p" || tag === "span" || tag === "li") return "text";
    return tag;
  }

  function cleanText(s, maxLen) {
    return String(s || "").replace(/\s+/g, " ").trim().slice(0, maxLen || 600);
  }

  function findSectionElement(el) {
    let cur = el ? el.parentElement : null;
    for (let depth = 0; cur && depth < 5; depth++) {
      const tag = (cur.tagName || "").toLowerCase();
      if (["section", "article", "header", "footer", "main", "nav", "aside", "form"].indexOf(tag) !== -1) {
        return cur;
      }
      if (cur.outerHTML && cur.outerHTML.length >= 400 && cur.outerHTML.length <= 6000) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return el && el.parentElement ? el.parentElement : el;
  }

  const SENSITIVE_PARAM_RE = /(?:^|[_-])(token|key|secret|auth|code|pass(?:word|wd)?|session|sid|sig(?:nature)?|jwt|apikey|api_key|access_token|refresh_token|id_token|credential|nonce)(?:$|[_-])/i;
  const SENSITIVE_ATTR_RE = /(token|secret|auth|csrf|nonce|session|key|password)/i;

  function sanitizeUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return "";
    try {
      const u = new URL(rawUrl);
      u.username = "";
      u.password = "";
      if (u.search) {
        const params = new URLSearchParams(u.search);
        let changed = false;
        for (const k of Array.from(params.keys())) {
          if (SENSITIVE_PARAM_RE.test(k)) {
            params.set(k, "[REDACTED]");
            changed = true;
          }
        }
        if (changed) u.search = "?" + params.toString();
      }
      return u.toString();
    } catch (_) {
      return String(rawUrl).slice(0, 2048);
    }
  }

  function scrubElementClone(node) {
    if (!node || typeof node.querySelectorAll !== "function") return node;
    const dropSel = 'script, style, noscript, input[type="hidden"], input[type="password"]';
    Array.from(node.querySelectorAll(dropSel)).forEach(function (child) {
      if (child.parentNode) child.parentNode.removeChild(child);
    });
    const all = [node].concat(Array.from(node.querySelectorAll("*")));
    all.forEach(function (el) {
      const tag = String(el.tagName || "").toLowerCase();
      if (tag === "input" || tag === "option") {
        if (typeof el.removeAttribute === "function") el.removeAttribute("value");
        try { el.value = ""; } catch (_) {}
      } else if (tag === "textarea") {
        el.textContent = "";
        try { el.value = ""; } catch (_) {}
      }
      if (el.attributes) {
        Array.from(el.attributes).forEach(function (attr) {
          const name = String(attr.name || "").toLowerCase();
          if (name.startsWith("data-") && SENSITIVE_ATTR_RE.test(name)) {
            el.removeAttribute(attr.name);
          }
        });
      }
    });
    return node;
  }

  function sanitizeHtmlString(rawHtml, maxLen) {
    let s = String(rawHtml || "");
    s = s.replace(/<script\b[\s\S]*?<\/script>/gi, "");
    s = s.replace(/<style\b[\s\S]*?<\/style>/gi, "");
    s = s.replace(/<input\b[^>]*type=["']?(?:hidden|password)["']?[^>]*>/gi, "");
    s = s.replace(/(<(?:input|option)\b[^>]*?)\s+value=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "$1");
    s = s.replace(/(<textarea\b[^>]*>)[\s\S]*?(<\/textarea>)/gi, "$1$2");
    return s.slice(0, maxLen || 2000);
  }

  function safeOuterHTML(el, maxLen) {
    if (!el) return "";
    if (typeof el.cloneNode === "function") {
      try {
        const clone = scrubElementClone(el.cloneNode(true));
        if (typeof clone.outerHTML === "string") return sanitizeHtmlString(clone.outerHTML, maxLen);
      } catch (_) {}
    }
    return sanitizeHtmlString(el.outerHTML || "", maxLen);
  }

  function safeVisibleText(el, maxLen) {
    if (!el) return "";
    const tag = String(el.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") {
      const safeHint = (typeof el.getAttribute === "function" && (el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("name"))) || "";
      return cleanText(safeHint, maxLen || 200);
    }
    if (typeof el.cloneNode === "function") {
      try {
        const clone = scrubElementClone(el.cloneNode(true));
        return cleanText(clone.textContent || "", maxLen || 800);
      } catch (_) {}
    }
    return cleanText(el.innerText || el.textContent || (typeof el.getAttribute === "function" ? el.getAttribute("alt") : "") || "", maxLen || 800);
  }

  function captureTarget(el, lib) {
    const h = lib || globalThis.Herman;
    const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
    const sectionEl = findSectionElement(el);
    const scrollX = typeof window !== "undefined" ? window.scrollX || 0 : 0;
    const scrollY = typeof window !== "undefined" ? window.scrollY || 0 : 0;
    const visibleText = safeVisibleText(el, 800);
    const nearbyText = sectionEl && sectionEl !== el
      ? safeVisibleText(sectionEl, 800)
      : "";

    return {
      url: sanitizeUrl(typeof location !== "undefined" ? location.href : ""),
      pageTitle: typeof document !== "undefined" ? cleanText(document.title, 200) : "",
      elementType: elementTypeOf(el),
      visibleText: visibleText,
      nearbyText: nearbyText,
      selector: h ? h.buildSelector(el) : "",
      domPath: h ? h.buildDomPath(el) : "",
      rect: {
        x: Math.round(rect.left + scrollX),
        y: Math.round(rect.top + scrollY),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      outerHTML: safeOuterHTML(el, 2000),
      sectionHTML: sectionEl ? safeOuterHTML(sectionEl, 6000) : "",
    };
  }

  function createPicker(opts) {
    const isOwnUi = opts.isOwnUi;
    const onPick = opts.onPick;
    let active = false;
    let boxEl = null;

    function ensureBox() {
      if (boxEl) return boxEl;
      boxEl = document.createElement("div");
      boxEl.className = "ha-hover-box";
      boxEl.style.display = "none";
      document.documentElement.appendChild(boxEl);
      return boxEl;
    }

    function onMove(e) {
      if (!active) return;
      const el = e.target;
      if (!el || isOwnUi(el)) {
        if (boxEl) boxEl.style.display = "none";
        return;
      }
      const r = el.getBoundingClientRect();
      const b = ensureBox();
      b.style.display = "block";
      b.style.top = r.top + "px";
      b.style.left = r.left + "px";
      b.style.width = r.width + "px";
      b.style.height = r.height + "px";
    }

    function onClick(e) {
      if (!active) return;
      const el = e.target;
      if (!el || isOwnUi(el)) return;
      e.preventDefault();
      e.stopPropagation();
      stop();
      onPick(el, captureTarget(el));
    }

    function onKeyDown(e) {
      if (active && e.key === "Escape") {
        e.preventDefault();
        stop();
        if (typeof opts.onCancel === "function") opts.onCancel();
      }
    }

    function start() {
      if (active) return;
      active = true;
      document.documentElement.classList.add("ha-picking");
      document.addEventListener("mousemove", onMove, true);
      document.addEventListener("click", onClick, true);
      document.addEventListener("keydown", onKeyDown, true);
    }

    function stop() {
      if (!active) return;
      active = false;
      document.documentElement.classList.remove("ha-picking");
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKeyDown, true);
      if (boxEl) boxEl.style.display = "none";
    }

    function destroy() {
      stop();
      if (boxEl && boxEl.parentNode) boxEl.parentNode.removeChild(boxEl);
      boxEl = null;
    }

    return { start: start, stop: stop, destroy: destroy, isActive: function () { return active; } };
  }

  return {
    captureTarget: captureTarget,
    elementTypeOf: elementTypeOf,
    sanitizeUrl: sanitizeUrl,
    sanitizeHtmlString: sanitizeHtmlString,
    createPicker: createPicker,
  };
});
