// Exercise generator for Daily Quizzes, Adaptive Mistake Drills, Review Quizzes & Speech
import { ALL_VOCAB, PHRASAL_VERBS, IRREGULAR_VERBS, DAY_MAP, VOCAB_MAP, PV_MAP, IV_MAP } from './curriculum.js';

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function pickDistractors(pool, excludeId, count, getText) {
  const candidates = shuffle(pool.filter(item => item.id !== excludeId));
  const picked = [];
  const seen = new Set();
  for (const item of candidates) {
    const text = getText(item);
    if (!seen.has(text)) {
      seen.add(text);
      picked.push(text);
      if (picked.length === count) break;
    }
  }
  return picked;
}

// Build a single vocabulary question in a chosen format
export function makeVocabQuestion(v, format = 'cloze') {
  if (format === 'typed') {
    const firstLetter = v.word[0];
    return {
      mode: 'typed',
      type: 'vocab',
      itemId: v.id,
      day: v.day,
      label: v.word,
      badge: 'Vocab · Active Recall',
      prompt: `Type the missing word:\n"${v.cloze}"`,
      hint: `Meaning: ${v.definition} (starts with "${firstLetter.toUpperCase()}", ${v.word.length} letters)`,
      answerText: v.word,
      explanation: `"${v.word}" (${v.pos}) means: ${v.definition}. Example: ${v.example}`,
    };
  }

  if (format === 'definition') {
    const distractors = pickDistractors(ALL_VOCAB, v.id, 3, x => x.word);
    const options = shuffle([v.word, ...distractors]);
    return {
      mode: 'mcq',
      type: 'vocab',
      itemId: v.id,
      day: v.day,
      label: v.word,
      badge: 'Vocab · Meaning',
      prompt: `Which word means: "${v.definition}"?`,
      options,
      answer: options.indexOf(v.word),
      explanation: `"${v.word}" (${v.pos}) — ${v.collocation}. Example: ${v.example}`,
    };
  }

  // Default: context cloze
  const distractors = pickDistractors(ALL_VOCAB, v.id, 3, x => x.word);
  const options = shuffle([v.word, ...distractors]);
  return {
    mode: 'mcq',
    type: 'vocab',
    itemId: v.id,
    day: v.day,
    label: v.word,
    badge: 'Vocab · Context',
    prompt: `Choose the best word to complete the sentence:\n"${v.cloze}"`,
    options,
    answer: options.indexOf(v.word),
    explanation: `"${v.word}" means: ${v.definition}. Collocation: ${v.collocation}.`,
  };
}

// Build a single phrasal verb question in a chosen format
export function makePVQuestion(pv, dayNum, format = 'cloze') {
  if (format === 'typed') {
    return {
      mode: 'typed',
      type: 'pv',
      itemId: pv.id,
      day: dayNum,
      label: pv.verb,
      badge: 'Phrasal Verb · Recall',
      prompt: `Type the phrasal verb that fits:\n"${pv.cloze}"`,
      hint: `Meaning: ${pv.meaning} (Formal: ${pv.formalEquivalent})`,
      answerText: pv.verb,
      explanation: `"${pv.verb}" means: ${pv.meaning}. Example: ${pv.example}`,
    };
  }

  if (format === 'formal') {
    const distractors = pickDistractors(PHRASAL_VERBS, pv.id, 3, x => x.verb);
    const options = shuffle([pv.verb, ...distractors]);
    return {
      mode: 'mcq',
      type: 'pv',
      itemId: pv.id,
      day: dayNum,
      label: pv.verb,
      badge: 'Phrasal Verb · Meaning',
      prompt: `Which phrasal verb means "${pv.meaning}" (similar to "${pv.formalEquivalent}")?`,
      options,
      answer: options.indexOf(pv.verb),
      explanation: `"${pv.verb}" — ${pv.example}`,
    };
  }

  // Default: context cloze
  const distractors = pickDistractors(PHRASAL_VERBS, pv.id, 3, x => x.verb);
  const options = shuffle([pv.verb, ...distractors]);
  return {
    mode: 'mcq',
    type: 'pv',
    itemId: pv.id,
    day: dayNum,
    label: pv.verb,
    badge: 'Phrasal Verb · Context',
    prompt: `Complete the sentence with the right phrasal verb:\n"${pv.cloze}"`,
    options,
    answer: options.indexOf(pv.verb),
    explanation: `"${pv.verb}" means: ${pv.meaning}. Formal equivalent: ${pv.formalEquivalent}.`,
  };
}

export function makeGrammarQuestion(gq) {
  // Shuffle options while preserving correct index
  const indexed = gq.options.map((text, idx) => ({ text, isCorrect: idx === gq.answer }));
  const shuffled = shuffle(indexed);
  return {
    mode: 'mcq',
    type: 'grammar',
    itemId: gq.id,
    day: gq.day,
    label: gq.topic,
    badge: 'Grammar · B1 → B2',
    prompt: gq.prompt,
    options: shuffled.map(x => x.text),
    answer: shuffled.findIndex(x => x.isCorrect),
    explanation: gq.explanation,
  };
}

export function makeWritingQuestion(wq) {
  const indexed = wq.options.map((text, idx) => ({ text, isCorrect: idx === wq.answer }));
  const shuffled = shuffle(indexed);
  return {
    mode: 'mcq',
    type: 'writing',
    itemId: wq.id,
    day: wq.day,
    label: wq.topic,
    badge: 'Sentence Craft · Writing',
    prompt: wq.prompt,
    options: shuffled.map(x => x.text),
    answer: shuffled.findIndex(x => x.isCorrect),
    explanation: wq.explanation,
  };
}

export function makeTenseQuestion(tq, format = 'mcq') {
  if (tq.kind === 'type_tense') {
    return {
      mode: 'typed',
      type: 'tense',
      itemId: tq.id,
      day: tq.day,
      label: tq.topic,
      badge: tq.tenseLabel,
      prompt: tq.prompt,
      hint: tq.hint,
      answerText: tq.displayAnswer,
      explanation: tq.explanation,
    };
  }
  if (tq.kind === 'spot_error') {
    const indexed = tq.segments.map((text, idx) => ({ text, isCorrect: idx === tq.errorIndex }));
    return {
      mode: 'mcq',
      type: 'tense',
      itemId: tq.id,
      day: tq.day,
      label: tq.topic,
      badge: tq.tenseLabel,
      prompt: `${tq.prompt}\n"${tq.segments.join(' ')}"`,
      options: indexed.map(x => x.text),
      answer: indexed.findIndex(x => x.isCorrect),
      explanation: `Fix: "${tq.correction}" — ${tq.explanation}`,
    };
  }
  if (format === 'typed') {
    const answerText = tq.options[tq.answer];
    return {
      mode: 'typed',
      type: 'tense',
      itemId: tq.id,
      day: tq.day,
      label: tq.topic,
      badge: `Verb Tense · ${tq.tenseLabel}`,
      prompt: tq.prompt,
      hint: `Base verb: "${tq.verbBase}" (${tq.tenseLabel})`,
      answerText,
      explanation: tq.explanation,
    };
  }
  const indexed = tq.options.map((text, idx) => ({ text, isCorrect: idx === tq.answer }));
  const shuffled = shuffle(indexed);
  return {
    mode: 'mcq',
    type: 'tense',
    itemId: tq.id,
    day: tq.day,
    label: tq.topic,
    badge: `Verb Tense · ${tq.tenseLabel}`,
    prompt: tq.prompt,
    options: shuffled.map(x => x.text),
    answer: shuffled.findIndex(x => x.isCorrect),
    explanation: tq.explanation,
  };
}

// 10-question daily quiz: 3 vocab + 3 phrasal verbs + 2 grammar + 2 sentence craft
export function buildDailyQuiz(dayNum) {
  const dayData = DAY_MAP[dayNum];
  if (!dayData) return [];
  const vocabSample = shuffle(dayData.vocab).slice(0, 3);
  const vocabQs = vocabSample.map((v, i) => makeVocabQuestion(v, i === 1 ? 'definition' : 'cloze'));

  const pvQs = dayData.phrasalVerbs.map((entry, i) => {
    const pv = PV_MAP[entry.id];
    return makePVQuestion(pv, dayNum, i === 1 ? 'formal' : 'cloze');
  });

  const grammarQs = dayData.lesson.questions.map(gq => makeGrammarQuestion(gq));
  const writingQs = (dayData.writing?.questions || []).map(wq => makeWritingQuestion(wq));

  return [...vocabQs, ...pvQs, ...grammarQs, ...writingQs];
}

// Adaptive Mistake Clinic: generates fresh, varied exercises to fix mistakes
export function buildMistakeDrill(mistakesList, limit = 8) {
  const selected = shuffle(mistakesList).slice(0, limit);
  const questions = [];

  for (const m of selected) {
    if (m.type === 'vocab') {
      const v = VOCAB_MAP[m.itemId];
      if (!v) continue;
      const format = m.streakToFix === 0 ? 'cloze' : 'typed';
      questions.push({ ...makeVocabQuestion(v, format), mistakeKey: m.key });
    } else if (m.type === 'pv') {
      const pv = PV_MAP[m.itemId];
      if (!pv) continue;
      const format = m.streakToFix === 0 ? 'formal' : 'typed';
      questions.push({ ...makePVQuestion(pv, m.day || 1, format), mistakeKey: m.key });
    } else if (m.type === 'grammar') {
      const dayData = DAY_MAP[m.day];
      const gq = dayData?.lesson.questions.find(q => q.id === m.itemId);
      if (!gq) continue;
      questions.push({ ...makeGrammarQuestion(gq), mistakeKey: m.key });
    } else if (m.type === 'writing') {
      const dayData = DAY_MAP[m.day];
      const wq = dayData?.writing?.questions.find(q => q.id === m.itemId);
      if (!wq) continue;
      questions.push({ ...makeWritingQuestion(wq), mistakeKey: m.key });
    } else if (m.type === 'tense') {
      const dayData = DAY_MAP[m.day];
      const tq = dayData?.tenseExercises?.find(q => q.id === m.itemId);
      if (!tq) continue;
      const format = m.streakToFix === 0 ? 'mcq' : 'typed';
      questions.push({ ...makeTenseQuestion(tq, format), mistakeKey: m.key });
    }
  }
  return questions;
}

// Review Quiz across unlocked/completed days
export function buildReviewQuiz(maxDay, filterType = 'all', limit = 8) {
  const unlockedDays = [];
  for (let d = 1; d <= Math.min(maxDay, 60); d++) unlockedDays.push(DAY_MAP[d]);

  const pool = [];
  if (filterType === 'all' || filterType === 'vocab') {
    const vocabList = unlockedDays.flatMap(d => d.vocab);
    shuffle(vocabList).slice(0, filterType === 'vocab' ? limit : 3).forEach((v, i) => {
      pool.push(makeVocabQuestion(v, i % 2 === 0 ? 'cloze' : 'definition'));
    });
  }
  if (filterType === 'all' || filterType === 'pv') {
    const pvIds = new Set(unlockedDays.flatMap(d => d.phrasalVerbs.map(p => p.id)));
    const pvList = [...pvIds].map(id => PV_MAP[id]).filter(Boolean);
    shuffle(pvList).slice(0, filterType === 'pv' ? limit : 2).forEach((pv, i) => {
      pool.push(makePVQuestion(pv, maxDay, i % 2 === 0 ? 'cloze' : 'formal'));
    });
  }
  if (filterType === 'all' || filterType === 'grammar') {
    const gList = unlockedDays.flatMap(d => d.lesson.questions);
    shuffle(gList).slice(0, filterType === 'grammar' ? limit : 1).forEach(gq => {
      pool.push(makeGrammarQuestion(gq));
    });
  }
  if (filterType === 'all' || filterType === 'writing') {
    const wList = unlockedDays.flatMap(d => d.writing?.questions || []);
    // Deduplicate prompts when spiraling across days
    const seenPrompts = new Set();
    const uniqueW = shuffle(wList).filter(q => {
      if (seenPrompts.has(q.prompt)) return false;
      seenPrompts.add(q.prompt);
      return true;
    });
    uniqueW.slice(0, filterType === 'writing' ? limit : 1).forEach(wq => {
      pool.push(makeWritingQuestion(wq));
    });
  }
  if (filterType === 'all' || filterType === 'tense') {
    const tList = unlockedDays.flatMap(d => d.tenseExercises || []);
    shuffle(tList).slice(0, filterType === 'tense' ? limit : 2).forEach(tq => {
      pool.push(makeTenseQuestion(tq, 'mcq'));
    });
  }

  return shuffle(pool).slice(0, limit);
}

// Instant offline checker for Daily Sentence Craft rewrite practice
export function evaluateSentencePractice(userText, writing) {
  const raw = (userText || '').trim();
  const lower = raw.toLowerCase();
  const notes = [];
  let issues = 0;

  if (raw.split(/\s+/).filter(Boolean).length < 4) {
    return {
      status: 'close',
      notes: ['Write a full sentence (at least 4 words) to practice the structure.'],
      modelAnswer: writing.modelAnswer,
    };
  }

  if (!/^[A-Z]/.test(raw)) {
    notes.push('Start your sentence with a capital letter.');
    issues += 1;
  }
  if (!/[.!?]$/.test(raw)) {
    notes.push('End your sentence with proper punctuation (., !, or ?).');
    issues += 1;
  }

  const avoidHit = (writing.avoid || []).find(bad => lower.includes(bad.toLowerCase()));
  if (avoidHit) {
    notes.push(`Try removing or replacing "${avoidHit}" for a cleaner sentence.`);
    issues += 1;
  }

  const keywords = writing.keywords || [];
  if (keywords.length > 0) {
    const matched = keywords.some(k => lower.includes(k.toLowerCase()));
    if (!matched) {
      notes.push(`Consider using one of the target patterns/words (${keywords.slice(0, 3).join(', ')}) to nail this technique.`);
      issues += 1;
    }
  }

  if (issues === 0) {
    notes.push('Great sentence! Clean structure, punctuation, and target technique.');
  }

  return {
    status: issues === 0 ? 'great' : 'close',
    notes,
    modelAnswer: writing.modelAnswer,
  };
}

// Tolerant answer matcher for typed recall (handles minor punctuation/case/verb tense slips)
export function checkTypedAnswer(userInput, target) {
  const clean = s => s.toLowerCase().trim().replace(/[.,!?;:'"]/g, '').replace(/\s+/g, ' ');
  const u = clean(userInput);
  const t = clean(target);
  if (!u) return false;
  if (u === t) return true;
  // Allow simple plural or -ed/-ing inflection for single words/phrasal verbs in cloze sentences
  if (u === `${t}s` || u === `${t}ed` || u === `${t}d` || u === `${t}ing`) return true;
  // For multi-word phrasal verbs, check if first word is conjugated (e.g., "ran into" for "run into")
  const tParts = t.split(' ');
  const uParts = u.split(' ');
  if (tParts.length >= 2 && uParts.length === tParts.length) {
    const restMatch = tParts.slice(1).join(' ') === uParts.slice(1).join(' ');
    if (restMatch && uParts[0].slice(0, 2) === tParts[0].slice(0, 2)) return true;
  }
  return false;
}

// Web Speech API pronunciation (works smoothly on iOS/iPadOS Safari)
export function speakText(text, accent = 'en-US', rate = 0.95) {
  if (!('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = accent;
    utter.rate = rate;
    const voices = window.speechSynthesis.getVoices();
    const preferred = voices.find(v => v.lang === accent) || voices.find(v => v.lang.startsWith('en'));
    if (preferred) utter.voice = preferred;
    window.speechSynthesis.speak(utter);
  } catch (e) {
    console.warn('Speech failed:', e);
  }
}
