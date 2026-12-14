type ConsonantStep = {
  readonly emit: string;
  readonly step: number;
};

type ConsonantContext = {
  readonly upper: string;
  readonly index: number;
  readonly prev: string;
  readonly next: string;
  readonly next2: string;
};

type ConsonantHandler = (ctx: ConsonantContext) => ConsonantStep;

function isVowel(character: string): boolean {
  return (
    character === "A" ||
    character === "E" ||
    character === "I" ||
    character === "O" ||
    character === "U"
  );
}

function isSoftFollower(character: string): boolean {
  return character === "I" || character === "E" || character === "Y";
}

function mapC(ctx: ConsonantContext): ConsonantStep {
  if (ctx.next === "H") return { emit: "X", step: 2 };
  if (ctx.next === "I" && ctx.next2 === "A") return { emit: "X", step: 1 };
  if (isSoftFollower(ctx.next)) return { emit: "S", step: 1 };
  return { emit: "K", step: 1 };
}

function mapG(ctx: ConsonantContext): ConsonantStep {
  if (ctx.next === "H" && !isVowel(ctx.next2)) return { emit: "", step: 2 };
  if (ctx.next === "N" && ctx.index + 2 === ctx.upper.length) {
    return { emit: "", step: 2 };
  }
  if (isSoftFollower(ctx.next)) return { emit: "J", step: 1 };
  return { emit: "K", step: 1 };
}

function mapS(ctx: ConsonantContext): ConsonantStep {
  if (ctx.next === "H") return { emit: "X", step: 2 };
  if (ctx.next === "I" && (ctx.next2 === "O" || ctx.next2 === "A")) {
    return { emit: "X", step: 1 };
  }
  return { emit: "S", step: 1 };
}

function mapT(ctx: ConsonantContext): ConsonantStep {
  if (ctx.next === "H") return { emit: "0", step: 2 };
  if (ctx.next === "I" && (ctx.next2 === "O" || ctx.next2 === "A")) {
    return { emit: "X", step: 1 };
  }
  return { emit: "T", step: 1 };
}

const CONSONANT_HANDLERS: Readonly<Record<string, ConsonantHandler>> = {
  B: (ctx) => ({
    emit: ctx.prev === "M" && ctx.index === ctx.upper.length - 1 ? "" : "B",
    step: 1,
  }),
  C: mapC,
  D: (ctx) =>
    ctx.next === "G" && isSoftFollower(ctx.next2)
      ? { emit: "J", step: 2 }
      : { emit: "T", step: 1 },
  F: () => ({ emit: "F", step: 1 }),
  G: mapG,
  H: (ctx) => ({
    emit: isVowel(ctx.next) && !isVowel(ctx.prev) ? "H" : "",
    step: 1,
  }),
  J: () => ({ emit: "J", step: 1 }),
  K: (ctx) => ({ emit: ctx.prev === "C" ? "" : "K", step: 1 }),
  L: () => ({ emit: "L", step: 1 }),
  M: () => ({ emit: "M", step: 1 }),
  N: () => ({ emit: "N", step: 1 }),
  P: (ctx) =>
    ctx.next === "H" ? { emit: "F", step: 2 } : { emit: "P", step: 1 },
  Q: () => ({ emit: "K", step: 1 }),
  R: () => ({ emit: "R", step: 1 }),
  S: mapS,
  T: mapT,
  V: () => ({ emit: "F", step: 1 }),
  W: (ctx) => ({ emit: isVowel(ctx.next) ? "W" : "", step: 1 }),
  X: () => ({ emit: "KS", step: 1 }),
  Y: (ctx) => ({ emit: isVowel(ctx.next) ? "Y" : "", step: 1 }),
  Z: () => ({ emit: "S", step: 1 }),
};

const SILENT_PREFIXES = ["KN", "GN", "PN", "AE", "WR"] as const;

function metaphoneStart(upper: string): {
  readonly prefix: string;
  readonly index: number;
} {
  if (SILENT_PREFIXES.some((prefix) => upper.startsWith(prefix))) {
    return { prefix: "", index: 1 };
  }
  if (upper.startsWith("X")) return { prefix: "S", index: 1 };
  if (upper.startsWith("WH")) return { prefix: "W", index: 2 };
  return { prefix: "", index: 0 };
}

function stepMetaphone(upper: string, index: number): ConsonantStep {
  const current = upper.charAt(index);
  const prev = index > 0 ? upper.charAt(index - 1) : "";
  if (current !== "C" && current === prev) {
    return { emit: "", step: 1 };
  }
  if (isVowel(current)) {
    return { emit: index === 0 ? current : "", step: 1 };
  }
  const handler = CONSONANT_HANDLERS[current];
  if (handler === undefined) return { emit: "", step: 1 };
  return handler({
    upper,
    index,
    prev,
    next: index + 1 < upper.length ? upper.charAt(index + 1) : "",
    next2: index + 2 < upper.length ? upper.charAt(index + 2) : "",
  });
}

export function metaphoneKey(word: string): string {
  const upper = word.toUpperCase().replace(/[^A-Z]/g, "");
  if (upper.length === 0) return "";
  const start = metaphoneStart(upper);
  let code = start.prefix;
  let index = start.index;
  while (index < upper.length && code.length < 8) {
    const nextStep = stepMetaphone(upper, index);
    code += nextStep.emit;
    index += nextStep.step;
  }
  return code;
}
