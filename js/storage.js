// Local state store with Mistake Bank, Spaced Repetition, Streaks & JSON Sync
const STORAGE_KEY = 'fluency60_b1b2_v1';

const DEFAULT_STATE = {
  version: 1,
  currentDay: 1,
  viewingDay: 1,
  completedDays: {},      // { [day]: { completedAt, score, total } }
  learnedVocab: [],       // ['v001', ...]
  learnedPV: [],          // ['pv01', ...]
  learnedIV: [],          // ['iv01', ...]
  practicedWriting: [],   // [1, 2, ...]
  mistakes: {},           // { [key]: { key, type, itemId, day, label, wrongCount, streakToFix, status, lastMissedAt, lastPracticedAt } }
  flashcards: {},         // { [key]: { intervalDays, ease, dueAt, reps } }
  streak: {
    count: 0,
    lastStudyDate: null,  // YYYY-MM-DD
  },
  settings: {
    theme: 'auto',        // 'auto' | 'light' | 'dark'
    voiceAccent: 'en-US', // 'en-US' | 'en-GB'
    speechRate: 0.95,
  },
};

function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function daysBetween(isoA, isoB) {
  if (!isoA || !isoB) return 999;
  const a = new Date(`${isoA}T00:00:00`);
  const b = new Date(`${isoB}T00:00:00`);
  return Math.round((b - a) / 86400000);
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      streak: { ...DEFAULT_STATE.streak, ...(parsed.streak || {}) },
      settings: { ...DEFAULT_STATE.settings, ...(parsed.settings || {}) },
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('Could not save state:', err);
  }
}

export function touchStreak(state) {
  const today = todayISO();
  const last = state.streak.lastStudyDate;
  if (last === today) return;
  if (last && daysBetween(last, today) === 1) {
    state.streak.count += 1;
  } else {
    state.streak.count = 1;
  }
  state.streak.lastStudyDate = today;
}

export function markVocabLearned(state, vocabId) {
  if (!state.learnedVocab.includes(vocabId)) {
    state.learnedVocab.push(vocabId);
  }
  touchStreak(state);
  saveState(state);
}

export function markPVLearned(state, pvId) {
  if (!state.learnedPV.includes(pvId)) {
    state.learnedPV.push(pvId);
  }
  touchStreak(state);
  saveState(state);
}

export function markIVLearned(state, ivId) {
  if (!state.learnedIV.includes(ivId)) {
    state.learnedIV.push(ivId);
  }
  touchStreak(state);
  saveState(state);
}

export function markWritingPracticed(state, dayNum) {
  if (!state.practicedWriting.includes(dayNum)) {
    state.practicedWriting.push(dayNum);
  }
  touchStreak(state);
  saveState(state);
}

export function recordMistake(state, { type, itemId, day, label }) {
  const key = `${type}:${itemId}`;
  const existing = state.mistakes[key];
  const now = new Date().toISOString();
  state.mistakes[key] = {
    key,
    type,
    itemId,
    day,
    label,
    wrongCount: (existing?.wrongCount || 0) + 1,
    streakToFix: 0,
    status: 'active',
    lastMissedAt: now,
    lastPracticedAt: now,
  };
  touchStreak(state);
  saveState(state);
}

export function recordMistakeSuccess(state, key) {
  const m = state.mistakes[key];
  if (!m) return false;
  m.streakToFix = (m.streakToFix || 0) + 1;
  m.lastPracticedAt = new Date().toISOString();
  let graduated = false;
  if (m.streakToFix >= 2) {
    m.status = 'fixed';
    graduated = true;
  }
  touchStreak(state);
  saveState(state);
  return graduated;
}

export function completeDay(state, dayNum, score, total, vocabIds, pvIds, ivIds = []) {
  const prev = state.completedDays[dayNum];
  const bestScore = prev ? Math.max(prev.score, score) : score;
  state.completedDays[dayNum] = {
    completedAt: new Date().toISOString(),
    score: bestScore,
    total,
  };
  vocabIds.forEach(id => {
    if (!state.learnedVocab.includes(id)) state.learnedVocab.push(id);
  });
  pvIds.forEach(id => {
    if (!state.learnedPV.includes(id)) state.learnedPV.push(id);
  });
  ivIds.forEach(id => {
    if (!state.learnedIV.includes(id)) state.learnedIV.push(id);
  });
  if (dayNum >= state.currentDay && dayNum < 60) {
    state.currentDay = dayNum + 1;
  }
  touchStreak(state);
  saveState(state);
}

export function rateFlashcard(state, key, quality) {
  // quality: 'again' (0) | 'good' (1) | 'easy' (2)
  const card = state.flashcards[key] || { intervalDays: 0, ease: 2.3, reps: 0, dueAt: 0 };
  if (quality === 'again') {
    card.reps = 0;
    card.intervalDays = 0;
    card.ease = Math.max(1.5, card.ease - 0.2);
    card.dueAt = Date.now() + 10 * 60 * 1000; // 10 minutes
  } else if (quality === 'good') {
    card.reps += 1;
    card.intervalDays = card.reps === 1 ? 1 : card.reps === 2 ? 3 : Math.round(card.intervalDays * card.ease);
    card.dueAt = Date.now() + card.intervalDays * 86400000;
  } else {
    card.reps += 1;
    card.ease = Math.min(2.8, card.ease + 0.15);
    card.intervalDays = card.reps === 1 ? 3 : Math.round(Math.max(2, card.intervalDays) * card.ease * 1.25);
    card.dueAt = Date.now() + card.intervalDays * 86400000;
  }
  state.flashcards[key] = card;
  touchStreak(state);
  saveState(state);
}

export function exportProgressJSON(state) {
  return JSON.stringify(state, null, 2);
}

export function importProgressJSON(jsonStr) {
  const parsed = JSON.parse(jsonStr);
  if (!parsed || typeof parsed !== 'object' || typeof parsed.currentDay !== 'number') {
    throw new Error('Invalid Fluency60 backup file.');
  }
  const merged = {
    ...structuredClone(DEFAULT_STATE),
    ...parsed,
    streak: { ...DEFAULT_STATE.streak, ...(parsed.streak || {}) },
    settings: { ...DEFAULT_STATE.settings, ...(parsed.settings || {}) },
  };
  saveState(merged);
  return merged;
}

export function resetAllProgress() {
  const fresh = structuredClone(DEFAULT_STATE);
  saveState(fresh);
  return fresh;
}
