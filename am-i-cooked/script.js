/* ============================================================
   1. THE QUESTIONS
   An array (list) of objects. Each object is one question.
   Each answer has "points" from 0 to 20.
   5 questions x 20 max points = 100 max score.
   Higher score = MORE cooked.
   ============================================================ */
const questions = [
  {
    question: "Your alarm goes off. What happens next?",
    answers: [
      { text: "I wake up before it even rings. I am the alarm.", points: 0 },
      { text: "One snooze. Maybe two. Very reasonable.", points: 7 },
      { text: "I snooze until my phone starts judging me.", points: 14 },
      { text: "Alarm? I wake up when the sun personally attacks me.", points: 20 },
    ],
  },
  {
    question: "You have a deadline in 24 hours. Progress so far?",
    answers: [
      { text: "Finished it last week. Just polishing.", points: 0 },
      { text: "About halfway. I'll be fine.", points: 7 },
      { text: "I opened the document. That counts, right?", points: 14 },
      { text: "Wait, what deadline?", points: 20 },
    ],
  },
  {
    question: "How is your bank account doing?",
    answers: [
      { text: "Healthy. I have savings AND an emergency fund.", points: 0 },
      { text: "Fine, as long as nothing unexpected happens.", points: 7 },
      { text: "I check it with one eye closed.", points: 14 },
      { text: "My bank sends me motivational quotes now.", points: 20 },
    ],
  },
  {
    question: "How many unread messages are on your phone?",
    answers: [
      { text: "Zero. Inbox zero lifestyle.", points: 0 },
      { text: "A few. I'll get to them.", points: 7 },
      { text: "Somewhere in the hundreds.", points: 14 },
      { text: "The red bubble just says '∞' now.", points: 20 },
    ],
  },
  {
    question: "Be honest. What did you eat today?",
    answers: [
      { text: "A balanced, home-cooked meal with vegetables.", points: 0 },
      { text: "Something decent. Mostly.", points: 7 },
      { text: "Instant noodles. Again.", points: 14 },
      { text: "Coffee, vibes and a single cracker.", points: 20 },
    ],
  },
];

/* ============================================================
   2. THE RESULTS
   Each result has a "min" score. We pick the highest "min"
   that the player's score is greater than or equal to.
   They are listed from highest to lowest on purpose.
   ============================================================ */
const results = [
  {
    min: 80,
    emoji: "💀",
    title: "Absolutely cooked",
    message: "You're not cooked, you're charcoal. Scientists want to study you. Please drink some water.",
  },
  {
    min: 60,
    emoji: "🔥",
    title: "Well done",
    message: "You're sizzling. Not burnt yet, but someone should check on you. Probably you.",
  },
  {
    min: 40,
    emoji: "🥵",
    title: "Medium rare",
    message: "Things are warming up. You're one bad Monday away from a full meltdown. Stay strong.",
  },
  {
    min: 20,
    emoji: "😎",
    title: "Lightly toasted",
    message: "A little crispy around the edges, but honestly? You're doing better than most of us.",
  },
  {
    min: 0,
    emoji: "🧊",
    title: "Completely raw",
    message: "Not cooked at all. Suspiciously well-adjusted. Are you lying, or just built different?",
  },
];

/* ============================================================
   3. GAME STATE
   "let" variables change while the quiz is running.
   ============================================================ */
let currentQuestionIndex = 0;  // which question we are on (0 = first)
let score = 0;                 // total points so far

/* ============================================================
   4. GRABBING ELEMENTS FROM THE HTML
   document.getElementById finds an element by its id="..."
   ============================================================ */
const startScreen = document.getElementById("start-screen");
const quizScreen = document.getElementById("quiz-screen");
const resultScreen = document.getElementById("result-screen");

const startButton = document.getElementById("start-btn");
const restartButton = document.getElementById("restart-btn");

const questionCounter = document.getElementById("question-counter");
const progressFill = document.getElementById("progress-fill");
const questionText = document.getElementById("question-text");
const answersContainer = document.getElementById("answers");

const scoreNumber = document.getElementById("score-number");
const meterFill = document.getElementById("meter-fill");
const resultEmoji = document.getElementById("result-emoji");
const resultTitle = document.getElementById("result-title");
const resultMessage = document.getElementById("result-message");

/* ============================================================
   5. SWITCHING SCREENS
   Removes "active" from every screen, then adds it to one.
   The CSS only shows a screen when it has the "active" class.
   ============================================================ */
function showScreen(screenToShow) {
  startScreen.classList.remove("active");
  quizScreen.classList.remove("active");
  resultScreen.classList.remove("active");
  screenToShow.classList.add("active");
}

/* ============================================================
   6. STARTING (AND RESTARTING) THE QUIZ
   ============================================================ */
function startQuiz() {
  currentQuestionIndex = 0;
  score = 0;
  showScreen(quizScreen);
  showQuestion();
}

/* ============================================================
   7. SHOWING A QUESTION
   ============================================================ */
function showQuestion() {
  const current = questions[currentQuestionIndex];

  // Update the "Question X of 5" text
  questionCounter.textContent =
    "Question " + (currentQuestionIndex + 1) + " of " + questions.length;

  // Update the progress bar width, e.g. question 2 of 5 = 20%
  const percent = (currentQuestionIndex / questions.length) * 100;
  progressFill.style.width = percent + "%";

  // Put the question text on the page
  questionText.textContent = current.question;

  // Remove the old answer buttons
  answersContainer.innerHTML = "";

  // Create one button for each answer
  current.answers.forEach(function (answer, index) {
    const button = document.createElement("button");
    button.className = "answer";
    button.textContent = answer.text;

    // Delay each button's animation a bit so they slide in one by one
    button.style.animationDelay = index * 0.08 + "s";

    // When this button is clicked, run selectAnswer
    button.addEventListener("click", function () {
      selectAnswer(button, answer.points);
    });

    answersContainer.appendChild(button);
  });
}

/* ============================================================
   8. WHEN THE PLAYER PICKS AN ANSWER
   ============================================================ */
function selectAnswer(clickedButton, points) {
  // Add this answer's points to the total
  score = score + points;

  // Highlight the chosen answer
  clickedButton.classList.add("selected");

  // Disable all buttons so the player can't click twice
  const allButtons = answersContainer.querySelectorAll(".answer");
  allButtons.forEach(function (btn) {
    btn.disabled = true;
  });

  // Wait a moment so the player sees their choice, then move on
  setTimeout(function () {
    currentQuestionIndex = currentQuestionIndex + 1;

    if (currentQuestionIndex < questions.length) {
      showQuestion();      // more questions left
    } else {
      showResult();        // that was the last one
    }
  }, 600); // 600 milliseconds = 0.6 seconds
}

/* ============================================================
   9. FINDING THE RIGHT RESULT FOR A SCORE
   .find() returns the FIRST item where the condition is true.
   Because results go from highest "min" to lowest, the first
   match is the correct one.
   ============================================================ */
function getResult(finalScore) {
  return results.find(function (result) {
    return finalScore >= result.min;
  });
}

/* ============================================================
   10. SHOWING THE FINAL RESULT
   ============================================================ */
function showResult() {
  progressFill.style.width = "100%";

  const result = getResult(score);
  resultEmoji.textContent = result.emoji;
  resultTitle.textContent = result.title;
  resultMessage.textContent = result.message;

  // Reset the meter and number before animating
  meterFill.style.width = "0%";
  scoreNumber.textContent = "0";

  showScreen(resultScreen);

  // Start the animations on the next frame so the browser
  // notices the change from 0% and animates it smoothly
  requestAnimationFrame(function () {
    meterFill.style.width = score + "%";
    animateScore(score);
  });
}

/* ============================================================
   11. COUNT-UP ANIMATION FOR THE SCORE
   Shows the number going from 0 up to the final score.
   requestAnimationFrame runs our function before each screen
   refresh (about 60 times per second).
   ============================================================ */
function animateScore(target) {
  const duration = 1200; // milliseconds
  const startTime = performance.now();

  function update(now) {
    // progress goes from 0 to 1 over the duration
    const progress = Math.min((now - startTime) / duration, 1);

    // "ease out": starts fast, slows down at the end
    const eased = 1 - Math.pow(1 - progress, 3);

    scoreNumber.textContent = Math.round(target * eased);

    if (progress < 1) {
      requestAnimationFrame(update); // keep going
    }
  }

  requestAnimationFrame(update);
}

/* ============================================================
   12. CONNECTING THE BUTTONS
   This is what makes the Start and Restart buttons work.
   ============================================================ */
startButton.addEventListener("click", startQuiz);
restartButton.addEventListener("click", startQuiz);
