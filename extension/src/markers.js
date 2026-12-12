// Herman Annotate Extension — numbered page markers & accessible comment popovers.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.HermanMarkers = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function createMarkers(opts) {
    const onSelect = opts.onSelect;
    const layer = document.createElement("div");
    layer.setAttribute("data-ha-ui", "markers");
    document.body.appendChild(layer);

    let popoverEl = null;

    function closePopover() {
      if (popoverEl && popoverEl.parentNode) popoverEl.parentNode.removeChild(popoverEl);
      popoverEl = null;
    }

    function showPopover(pin, ann, index) {
      closePopover();
      popoverEl = document.createElement("div");
      popoverEl.className = "ha-marker-popover";
      popoverEl.setAttribute("role", "tooltip");
      popoverEl.textContent = "#" + (index + 1) + ": " + (ann.instruction || "");
      popoverEl.style.left = (parseFloat(pin.style.left) + 18) + "px";
      popoverEl.style.top = (parseFloat(pin.style.top) - 10) + "px";
      layer.appendChild(popoverEl);
    }

    function resolveCoords(ann) {
      const t = ann.target || {};
      if (t.selector) {
        try {
          const el = document.querySelector(t.selector);
          if (el) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 || r.height > 0) {
              return { x: r.left + window.scrollX + Math.min(20, r.width / 2), y: r.top + window.scrollY + Math.min(20, r.height / 2) };
            }
          }
        } catch (_) {}
      }
      if (t.rect && typeof t.rect.x === "number" && typeof t.rect.y === "number") {
        return { x: t.rect.x + 12, y: t.rect.y + 12 };
      }
      return null;
    }

    function render(annotations) {
      closePopover();
      layer.textContent = "";
      (annotations || []).forEach(function (ann, idx) {
        const pos = resolveCoords(ann);
        if (!pos) return;
        const pin = document.createElement("button");
        pin.type = "button";
        pin.className = "ha-marker-pin";
        pin.textContent = String(idx + 1);
        pin.setAttribute("aria-label", "Annotation " + (idx + 1));
        if (ann.result && ann.result.status) pin.setAttribute("data-status", ann.result.status);
        pin.style.left = pos.x + "px";
        pin.style.top = pos.y + "px";
        pin.addEventListener("mouseenter", function () { showPopover(pin, ann, idx); });
        pin.addEventListener("mouseleave", closePopover);
        pin.addEventListener("focus", function () { showPopover(pin, ann, idx); });
        pin.addEventListener("blur", closePopover);
        pin.addEventListener("click", function (e) {
          e.preventDefault();
          e.stopPropagation();
          closePopover();
          if (onSelect) onSelect(ann.annotationId);
        });
        layer.appendChild(pin);
      });
    }

    function destroy() {
      closePopover();
      if (layer.parentNode) layer.parentNode.removeChild(layer);
    }

    return { render: render, destroy: destroy, root: layer };
  }

  return { createMarkers: createMarkers };
});
