(() => {
  "use strict";
  const IGNORED = ".mg-fnspace, .mg-fnbreak, .mg-softbreak, wbr";
  const BARRIER = "br, img, [contenteditable='false'], [data-note], .mg-temp, .mg-ai-draft, .mg-ai-imgwait, .trk-del, .mg-eq, .mg-shape, .mg-chart";

  function segments(block, extraBarrier) {
    const parts = [];
    let segment = { runs: [], text: "" };
    const cut = () => {
      if (segment.runs.length) parts.push(segment);
      segment = { runs: [], text: "" };
    };
    function walk(node) {
      if (node.nodeType === Node.TEXT_NODE && node.length) {
        const start = segment.text.length;
        segment.text += node.data;
        segment.runs.push({ node, start, end: segment.text.length });
      } else if (node.nodeType === Node.ELEMENT_NODE && !node.matches(IGNORED)) {
        if (node.matches(BARRIER) || (extraBarrier && node.matches(extraBarrier))) cut();
        else node.childNodes.forEach(walk);
      }
    }
    block.childNodes.forEach(walk);
    cut();
    return parts;
  }

  function bounds(runs, selection) {
    if (!selection) return [0, runs.at(-1).end];
    const chosen = runs.filter(({ node }) => selection.intersectsNode(node));
    if (!chosen.length) return null;
    const first = chosen[0], last = chosen.at(-1);
    return [first.start + (first.node === selection.startContainer ? selection.startOffset : 0),
      last.start + (last.node === selection.endContainer ? selection.endOffset : last.node.length)];
  }

  window.MGTextRanges = { segments, bounds, BARRIER };
})();
