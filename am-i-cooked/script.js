const verdicts = [
  { emoji: "🥶", title: "Totally fine", text: "Raw. Not even close to cooked. Relax." },
  { emoji: "🙂", title: "Lightly toasted", text: "A little warm, but you've got this." },
  { emoji: "😬", title: "Medium rare", text: "Things are heating up. Time to act." },
  { emoji: "🥵", title: "Well done", text: "You're pretty cooked. Damage control mode." },
  { emoji: "💀", title: "Absolutely cooked", text: "Charcoal. Accept your fate gracefully." },
];

const form = document.getElementById("cook-form");
const input = document.getElementById("situation");
const result = document.getElementById("result");

// Simple deterministic hash so the same situation gives the same verdict.
function hash(str) {
  let h = 0;
  for (const ch of str.trim().toLowerCase()) {
    h = (h * 31 + ch.codePointAt(0)) >>> 0;
  }
  return h;
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = input.value;
  if (!text.trim()) return;

  const verdict = verdicts[hash(text) % verdicts.length];
  document.getElementById("verdict-emoji").textContent = verdict.emoji;
  document.getElementById("verdict-title").textContent = verdict.title;
  document.getElementById("verdict-text").textContent = verdict.text;

  // Restart the animation on each submit.
  result.classList.add("hidden");
  void result.offsetWidth;
  result.classList.remove("hidden");
});
