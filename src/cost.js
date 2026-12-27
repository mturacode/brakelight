// Weights, not bills. Claude in list-price dollars per million tokens, Codex in credits per million (both read 27 Dec 2026).
// Your plan is not charged this way, but the proportions show what is heavy. How much of your quota it takes is learned from your own readings.
const P = [ // pattern, input, cache read, cache write, output
  [/fable/, 8, 0.2, 10, 40], [/opus/, 4, 0.2, 5, 20], [/sonnet/, 2, 0.1, 2.5, 10], [/haiku/, 0.5, 0.05, 0.625, 2.5],
  [/6\.[23]-astra/, 200, 10, 200, 1000], [/astra/, 250, 25, 250, 1250], [/6(?:\.\d)?-sol/, 50, 2.5, 50, 250], [/5\.\d-sol/, 125, 12.5, 125, 750], [/6(?:\.\d)?-terra/, 25, 1.25, 25, 125], [/terra/, 50, 5, 50, 300], [/6(?:\.\d)?-luna/, 2.5, 0.25, 2.5, 12.5], [/luna/, 5, 0.5, 5, 30],
  [/gpt|codex/, 50, 5, 50, 250],
];
export const rates = (model) => P.find(([re]) => re.test(String(model))) ?? [null, 4, 0.2, 5, 20];
export const weight = (u, model) => { const [, i, r, w, o] = rates(model); return u.input * i + u.read * r + u.write * w + u.output * o; };
/** How heavy a model is next to another, for guessing about a model you have not used yet. */
export const ratio = (a, b) => rates(a)[1] / rates(b)[1];
