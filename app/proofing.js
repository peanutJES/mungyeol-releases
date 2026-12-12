(function (root, factory) {
  const proofing = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = proofing;
  } else {
    root.KoreanProofing = proofing;
  }
})(globalThis, function () {
  "use strict";

  const letter = "[\\p{L}\\p{N}\\p{M}_]";
  const wordStart = "(?<!" + letter + ")";
  const wordEnd = "(?!" + letter + ")";
  const koreanParticle = "(?:으로부터|으로|에서는|에서|에게는|에게|에선|에게서|부터|까지|에도|이나|이라도|이라|이며|이고|이면|처럼|만큼|[은는이가을를에도만과와의로께랑])?";

  function wordRule(word, replacement, suffix = "", message) {
    return { pattern: new RegExp(wordStart + word + "(?=" + suffix + wordEnd + ")", "gu"), replacement, message };
  }

  const spellingWords = [
    ["몇[ \\t]*일", "며칠", koreanParticle],
    ["웬지", "왠지"],
    ["왠일", "웬일", koreanParticle],
    ["왠만", "웬만", "(?:하[다고니며면자]|한다|한|하게|하므로|하여|해(?:서(?:는)?|선|도)?|했(?:다|고|던|으면|습니다|어요)|할|하죠|합니다)?"],
    ["뵈요", "봬요"],
    ["봽겠습니다", "뵙겠습니다"],
    ["어떻해", "어떡해"],
    ["역활", "역할", koreanParticle],
    ["설겆이", "설거지", koreanParticle],
    ["갯수", "개수", koreanParticle],
    ["깨끗히", "깨끗이"],
    ["곰곰히", "곰곰이"],
    ["틈틈히", "틈틈이"],
    ["일일히", "일일이"],
    ["오랫만", "오랜만", koreanParticle],
    ["희안", "희한", "(?:하다|한|하게|하네|해|했고|합니다|하다고|하다는|하니|해서|했어요)?"],
    ["어의없", "어이없", "(?:다|는|고|어서|어|어요|습니다|음|었다|네|게|으면)?"],
  ].map(rule => wordRule(...rule));

  const spellingRules = [
    ...spellingWords,
    { pattern: /됬/gu, replacement: "됐" },
    { pattern: /됀/gu, replacement: "된" },
    { pattern: /됌/gu, replacement: "됨" },
    { pattern: /돼어/gu, replacement: "되어" },
    { pattern: /되요(?![\p{L}\p{N}\p{M}_])/gu, replacement: "돼요" },
    { pattern: /읍니다(?![\p{L}\p{N}\p{M}_])/gu, replacement: "습니다" },
    { pattern: /(?<=[가-힣])세여(?![\p{L}\p{N}\p{M}_])/gu, replacement: "세요" },
    { pattern: /(?<=[가-힣])네여(?![\p{L}\p{N}\p{M}_])/gu, replacement: "네요" },
    { pattern: /(?<=[가-힣])까여(?![\p{L}\p{N}\p{M}_])/gu, replacement: "까요" },
    { pattern: /(?<![\p{L}\p{N}\p{M}_])금새(?![\p{L}\p{N}\p{M}_])/gu, replacement: "금세" },
    { pattern: /(?<![\p{L}\p{N}\p{M}_])문안하/gu, replacement: "무난하" },
    { pattern: /(?<![\p{L}\p{N}\p{M}_])일부로(?![\p{L}\p{N}\p{M}_])/gu, replacement: "일부러" },
    { pattern: /(?<![\p{L}\p{N}\p{M}_])어따(?=[ \t]*대고)/gu, replacement: "얻다" },
    { pattern: /(?<![\p{L}\p{N}\p{M}_])안되(?=[ \t]*[.!?]|요|$)/gu, replacement: "안 돼" },
  ];

  const EnglishCorrections = Object.freeze({
    teh: "the",
    recieve: "receive",
    recieves: "receives",
    recieved: "received",
    recieveing: "receiving",
    seperate: "separate",
    definately: "definitely",
    occurrance: "occurrence",
    occured: "occurred",
    enviroment: "environment",
  });

  const englishPattern = new RegExp(
    wordStart + "(?:" + Object.keys(EnglishCorrections).join("|") + ")" + wordEnd,
    "giu",
  );

  const possibilityPattern = new RegExp(
    wordStart + "([가-힣]+?)[ \\t]*수[ \\t]*([있없][가-힣]*)" + wordEnd,
    "gu",
  );
  const afterPattern = new RegExp(
    wordStart + "([가-힣]*[한된낸온본준간친쓴은운])([후뒤])(?=" + koreanParticle + wordEnd + ")",
    "gu",
  );
  const timePattern = new RegExp(
    wordStart + "(할|쓸|갈|올|볼|읽을|했을|봤을|만들|될|어릴|있을|없을)때(?=" + koreanParticle + wordEnd + ")",
    "gu",
  );
  const auxExistPattern = new RegExp(
    wordStart + "([가-힣]*(?:[아어여워와]|해|고|서))(있(?:다|는|고|어|었|을|으|기|지|음|습|던|게|도|네|니|으며|으면|어서|어요|었다|었던|습니다)?[가-힣]*)" + wordEnd,
    "gu",
  );
  const negativeAdverbPattern = new RegExp(wordStart + "않(?=[ \\t]+([가-힣]{2,})" + wordEnd + ")", "gu");
  const protectedPattern = /(?:https?:\/\/|www\.)[^\s<>()]+|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/giu;
  const quantityPattern = new RegExp(wordStart + "몇(년|월|번|명|개)(?=(?:인지|이다|입니다|이었다|일지|" + koreanParticle + ")" + wordEnd + ")", "gu");

  const redundancy = "같은 뜻이 겹쳐요. 한 표현만 써도 뜻이 전해져요.";
  const passive = "피동 표현이 겹쳐요. 짧게 다듬을 수 있어요.";
  const passiveEndings = "(?:다|고|게|니|나|는지|는|며|면서|면|기|길|도록|겠어요|겠다|겠지만|나요|네요|지)";
  const pastEndings = "(?:다|고|으며|으면|지만|으므로|던|는지|습니다|어요|네요|는가)";
  // These are editing suggestions. A small set leaves ambiguous phrasing alone.
  const styleRules = [
    wordRule("미리[ \\t]+사전에", "미리", "", redundancy),
    wordRule("사전에[ \\t]+미리", "사전에", "", redundancy),
    wordRule("지금[ \\t]+현재", "현재", koreanParticle, redundancy),
    wordRule("가장[ \\t]+최고", "최고", "(?:의|인)?", redundancy),
    wordRule("보여지", "보이", passiveEndings, passive),
    wordRule("보여진", "보인", "", passive),
    wordRule("보여졌", "보였", pastEndings, passive),
    wordRule("잊혀지", "잊히", passiveEndings, passive),
    wordRule("잊혀진", "잊힌", "", passive),
    wordRule("잊혀졌", "잊혔", pastEndings, passive),
  ];

  function endsWithRieul(word) {
    const lastSyllable = word.charCodeAt(word.length - 1);
    return (lastSyllable - 0xac00) % 28 === 8;
  }

  function matchCase(original, correction) {
    if (original === original.toUpperCase()) return correction.toUpperCase();
    if (original[0] === original[0].toUpperCase()) {
      return correction[0].toUpperCase() + correction.slice(1);
    }
    return correction;
  }

  function check(value) {
    const text = typeof value === "string" ? value : "";
    const candidates = [];

    function report(match, type, replacement, message) {
      if (match[0] === replacement) return;
      candidates.push({
        start: match.index,
        end: match.index + match[0].length,
        type: type,
        message: message || (type === "spelling" ? "표기를 확인해 보세요." : "띄어쓰기를 확인해 보세요."),
        replacement: replacement,
      });
    }

    for (const rule of spellingRules) {
      for (const match of text.matchAll(rule.pattern)) {
        report(match, "spelling", rule.replacement);
      }
    }
    for (const match of text.matchAll(negativeAdverbPattern)) {
      const verb = match[1];
      const penultimate = (verb.charCodeAt(verb.length - 2) - 0xac00) % 28;
      const conjugated = /(?:는다|한다|된다|겠다|아요|어요|해요|됩니다|합니다|습니다)$/u.test(verb)
        || (verb.endsWith("다") && penultimate === 20);
      let before = match.index - 1;
      while (before >= 0 && (text[before] === " " || text[before] === "\t")) before--;
      if (conjugated && text[before] !== "지") {
        report(match, "spelling", "안", "용언 앞에서 부정하는 말은 ‘안’으로 적습니다.");
      }
    }

    for (const match of text.matchAll(englishPattern)) {
      const correction = EnglishCorrections[match[0].toLowerCase()];
      if (correction) report(match, "spelling", matchCase(match[0], correction));
    }
    for (const match of text.matchAll(possibilityPattern)) {
      if (endsWithRieul(match[1])) {
        report(match, "spacing", match[1] + " 수 " + match[2]);
      }
    }
    for (const match of text.matchAll(afterPattern)) {
      report(match, "spacing", match[1] + " " + match[2]);
    }
    for (const match of text.matchAll(timePattern)) {
      report(match, "spacing", match[1] + " 때");
    }
    // 보조 용언 '있다'는 띄어 쓴다: 서있기 → 서 있기, 하고있다 → 하고 있다, 들어있는 → 들어 있는
    for (const match of text.matchAll(auxExistPattern)) {
      report(match, "spacing", match[1] + " " + match[2]);
    }
    for (const match of text.matchAll(/(?<![\p{L}\p{N}\p{M}_])([가-힣]*것)(같[가-힣]*)(?![\p{L}\p{N}\p{M}_])/gu)) {
      report(match, "spacing", match[1] + " " + match[2]);
    }
    for (const match of text.matchAll(/뿐만아니라(?![\p{L}\p{N}\p{M}_])/gu)) {
      report(match, "spacing", "뿐만 아니라");
    }
    for (const match of text.matchAll(quantityPattern)) {
      report(match, "spacing", "몇 " + match[1]);
    }
    for (const rule of styleRules) {
      for (const match of text.matchAll(rule.pattern)) {
        report(match, "style", rule.replacement, rule.message);
      }
    }

    if (candidates.length === 0) return [];

    const protectedRanges = Array.from(text.matchAll(protectedPattern), function (match) {
      return { start: match.index, end: match.index + match[0].length };
    });
    candidates.sort(function (left, right) {
      return left.start - right.start || right.end - left.end;
    });

    const results = [];
    let protectedIndex = 0;
    let lastEnd = 0;
    for (const candidate of candidates) {
      while (protectedRanges[protectedIndex]?.end <= candidate.start) {
        protectedIndex++;
      }
      const protectedRange = protectedRanges[protectedIndex];
      if (candidate.start < lastEnd || (protectedRange && candidate.end > protectedRange.start)) {
        continue;
      }
      results.push(candidate);
      lastEnd = candidate.end;
    }
    return results;
  }

  // 운영체제 사전에는 커서가 실제로 닿은 낱말 하나만 보낸다.
  function wordAt(text, offset) {
    if (typeof text !== "string" || offset < 0 || offset > text.length) return null;
    const left = Math.max(0, offset - 100);
    const part = text.slice(left, offset + 100);
    for (const match of part.matchAll(/[\p{L}\p{M}]+(?:['’\-][\p{L}\p{M}]+)*/gu)) {
      const start = left + match.index, end = start + match[0].length;
      if (offset < start || offset > end || match[0].length > 80) continue;
      const nextTo = (text[start - 1] || "") + (text[end] || "");
      if (/[\d_@/]/u.test(nextTo)) return null;
      return { start, end, word: match[0] };
    }
    return null;
  }
  // 서식이 섞인 낱말도 바뀌는 부분만 고친다. 문자 경계는 UTF-16의 서로게이트 쌍을 자르지 않는다.
  function edit(original, replacement) {
    const a = Array.from(original), b = Array.from(replacement);
    let i = 0, j = a.length, k = b.length;
    while (i < j && i < k && a[i] === b[i]) i++;
    while (j > i && k > i && a[j - 1] === b[k - 1]) { j--; k--; }
    return { start: a.slice(0,i).join("").length, end: a.slice(0,j).join("").length, text: b.slice(i,k).join("") };
  }

  return Object.freeze({ check, wordAt, edit });
});
