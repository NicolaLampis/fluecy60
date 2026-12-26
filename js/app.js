import { STAGES, WRITING_PILLARS, CONNECTOR_FAMILIES, DAYS, ALL_VOCAB, PHRASAL_VERBS, IRREGULAR_VERBS, DAY_MAP, PV_MAP, IV_MAP, VOCAB_MAP } from './curriculum.js';
import {
  loadState, saveState, markVocabLearned, markPVLearned, markIVLearned, markWritingPracticed,
  recordMistake, recordMistakeSuccess, completeDay, rateFlashcard,
  exportProgressJSON, importProgressJSON, resetAllProgress,
} from './storage.js';
import {
  buildDailyQuiz, buildMistakeDrill, buildReviewQuiz,
  checkTypedAnswer, evaluateSentencePractice, speakText,
} from './engine.js';

let state = loadState();
let activeTab = 'today';
let reviewSubTab = 'flashcards'; // 'flashcards' | 'lessons' | 'connectors' | 'writing' | 'lexicon'
let connectorFamilyFilter = 'all'; // 'all' | 'coordinating' | 'subordinating' | 'discourse' | 'phrase'
let mistakeFilter = 'all';       // 'all' | 'vocab' | 'pv' | 'grammar' | 'writing'
let lexiconQuery = '';
let lexiconType = 'all';         // 'all' | 'vocab' | 'pv'
let lexiconScope = 'unlocked';   // 'unlocked' | 'all'
let writingDrafts = {};          // { [day]: string }
let writingFeedback = {};        // { [day]: { status, notes, modelAnswer } }
let inlineTenseAnswers = {};     // { [exerciseId]: { selectedIdx, typedValue, isCorrect } }
let inlineTenseDrafts = {};      // { [exerciseId]: string }
let inlineTenseHints = {};       // { [exerciseId]: boolean }

// Flashcard session state
let fcQueue = [];
let fcIndex = 0;
let fcFlipped = false;

// Active quiz modal state
let quizSession = null;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function escapeHTML(str = '') {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function showToast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('show'), 2400);
}

function applyTheme() {
  const t = state.settings.theme || 'auto';
  if (t === 'auto') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', t);
  }
}

function getActiveMistakes(filter = 'all') {
  return Object.values(state.mistakes)
    .filter(m => m.status === 'active' && (filter === 'all' || m.type === filter))
    .sort((a, b) => (b.wrongCount - a.wrongCount) || (a.streakToFix - b.streakToFix));
}

function getFixedMistakes() {
  return Object.values(state.mistakes).filter(m => m.status === 'fixed');
}

function getConnectorPillClass(familyId) {
  if (familyId === 'coordinating') return 'pill-indigo';
  if (familyId === 'subordinating') return 'pill-emerald';
  if (familyId === 'discourse') return 'pill-amber';
  return 'pill-rose';
}

function updateChrome() {
  const activeCount = getActiveMistakes().length;
  const completedCount = Object.keys(state.completedDays).length;

  $('#topbarStreak').textContent = `🔥 ${state.streak.count}`;
  $('#sidebarStreak').textContent = `${state.streak.count} ${state.streak.count === 1 ? 'day' : 'days'}`;
  $('#sidebarCompleted').textContent = `${completedCount} / 60`;

  const titles = {
    today: `Day ${state.viewingDay} of 60`,
    path: '60-Day B1 → B2 Path',
    mistakes: 'Fix Mistakes',
    review: 'Review & Flashcards',
    progress: 'Progress & Settings',
  };
  $('#topbarTitle').textContent = titles[activeTab] || 'Fluency60';

  const badges = [$('#sidebarMistakeBadge'), $('#tabMistakeBadge')];
  badges.forEach(b => {
    if (activeCount > 0) {
      b.textContent = activeCount;
      b.classList.remove('hidden');
    } else {
      b.classList.add('hidden');
    }
  });

  $$('[data-tab]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === activeTab);
  });
}

function switchTab(tab) {
  activeTab = tab;
  if (tab === 'review' && reviewSubTab === 'flashcards') {
    rebuildFlashcardQueue();
  }
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

// ==========================================
// VIEW 1: TODAY
// ==========================================
function renderToday() {
  const dayData = DAY_MAP[state.viewingDay] || DAY_MAP[1];
  const isDone = Boolean(state.completedDays[dayData.day]);
  const doneInfo = state.completedDays[dayData.day];
  const activeMistakes = getActiveMistakes();

  const vocabLearnedToday = dayData.vocab.filter(v => state.learnedVocab.includes(v.id)).length;
  const pvLearnedToday = dayData.phrasalVerbs.filter(p => state.learnedPV.includes(p.id)).length;
  const ivLearnedToday = (dayData.irregularVerbs || []).filter(iv => (state.learnedIV || []).includes(iv.id)).length;
  const writingDoneToday = (state.practicedWriting || []).includes(dayData.day);
  const stepPct = Math.round(((vocabLearnedToday + pvLearnedToday + ivLearnedToday + (writingDoneToday ? 1 : 0) + (isDone ? 2 : 0)) / 13) * 100);
  const w = dayData.writing;
  const wDraft = writingDrafts[dayData.day] || '';
  const wRes = writingFeedback[dayData.day] || null;
  const ivList = dayData.irregularVerbs || [];
  const tenseList = dayData.tenseExercises || [];
  const conn = dayData.connector;

  return `
    <div class="stack">
      <section class="day-hero">
        <div class="day-hero-top">
          <span class="pill" style="background:rgba(255,255,255,0.2);color:#fff;">
            ${escapeHTML(dayData.stageName)}
          </span>
          <div class="day-switcher">
            <button id="prevDayBtn" ${dayData.day <= 1 ? 'disabled' : ''} aria-label="Previous day">‹</button>
            <span>Day ${dayData.day} / 60</span>
            <button id="nextDayBtn" ${dayData.day >= 60 ? 'disabled' : ''} aria-label="Next day">›</button>
          </div>
        </div>
        <h1>${escapeHTML(dayData.lesson.title)}</h1>
        <p>${isDone ? `Completed · Best quiz score: ${doneInfo.score}/${doneInfo.total}` : 'Today’s focus: 1 B1→B2 lesson, 5 new words, 3 phrasal verbs, 1 Sentence Craft drill, and a 10-question quiz.'}</p>
        <div class="hero-progress" aria-label="Daily progress">
          <div class="hero-progress-fill" style="width:${stepPct}%"></div>
        </div>
        <div class="row">
          <button class="btn" style="background:#fff;color:var(--accent);" id="startDailyQuizBtn">
            ${isDone ? 'Retake Daily Quiz' : 'Start Daily Quiz (10 Qs)'}
          </button>
          ${dayData.day !== state.currentDay ? `<button class="btn btn-sm" style="background:rgba(255,255,255,0.18);color:#fff;" id="jumpCurrentBtn">Go to Current Day (${state.currentDay})</button>` : ''}
        </div>
      </section>

      ${activeMistakes.length > 0 ? `
        <section class="mistake-banner">
          <div>
            <strong>${activeMistakes.length} ${activeMistakes.length === 1 ? 'mistake' : 'mistakes'} ready to fix</strong>
            <span>Fresh targeted exercises help turn past slips into strengths.</span>
          </div>
          <button class="btn btn-rose btn-sm" id="quickFixMistakesBtn">Practice Now</button>
        </section>
      ` : ''}

      <!-- 1. Lesson Briefing -->
      <section class="card">
        <div class="between" style="margin-bottom:8px;">
          <span class="pill pill-indigo">1 · B1 → B2 Lesson</span>
          <button class="btn-icon" data-speak="${escapeHTML(dayData.lesson.b2Upgrade)}" title="Listen to B2 example">🔊</button>
        </div>
        <p style="margin:0 0 10px;line-height:1.55;font-size:15px;">${escapeHTML(dayData.lesson.explanation)}</p>
        <div class="compare-grid">
          <div class="compare-box compare-b1">
            <span class="compare-label">Common B1 Slip</span>
            ${escapeHTML(dayData.lesson.b1Example)}
          </div>
          <div class="compare-box compare-b2">
            <span class="compare-label">Natural B2 Upgrade</span>
            ${escapeHTML(dayData.lesson.b2Upgrade)}
          </div>
        </div>
        <div class="tip-box"><strong>Quick Tip:</strong> ${escapeHTML(dayData.lesson.tip)}</div>
      </section>

      <!-- Connector of the Day (4 Families) -->
      ${conn ? `
        <section class="card stack" style="gap:10px;">
          <div class="between">
            <div class="row" style="gap:8px;">
              <span class="pill ${getConnectorPillClass(conn.familyId)}">${escapeHTML(conn.familyName)}</span>
              <span class="pill pill-muted">${escapeHTML(conn.function)}</span>
            </div>
            <button class="btn-icon" data-speak="${escapeHTML(`${conn.word}. ${conn.examples[0]} ${conn.examples[1]}`)}" title="Listen to both examples" aria-label="Listen to connector examples">🔊</button>
          </div>
          <div class="between">
            <div>
              <div class="section-sub" style="margin-bottom:2px;">Connector of the Day</div>
              <strong style="font-size:21px;letter-spacing:-0.01em;">${escapeHTML(conn.word)}</strong>
            </div>
            <span class="connector-pattern">${escapeHTML(conn.pattern)}</span>
          </div>
          <div class="connector-examples">
            <div class="connector-ex">
              <span class="connector-ex-num">1</span>
              <span>${escapeHTML(conn.examples[0])}</span>
            </div>
            <div class="connector-ex">
              <span class="connector-ex-num">2</span>
              <span>${escapeHTML(conn.examples[1])}</span>
            </div>
          </div>
          <div class="tip-box"><strong>Watch out:</strong> ${escapeHTML(conn.watchOut)}</div>
        </section>
      ` : ''}

      <!-- 2. 5 Daily Vocabulary Words -->
      <div class="section-head">
        <h2>2 · Today’s 5 New Words</h2>
        <span class="section-sub">${vocabLearnedToday}/5 marked</span>
      </div>
      <section class="study-grid">
        ${dayData.vocab.map(v => {
          const learned = state.learnedVocab.includes(v.id);
          return `
            <article class="word-card ${learned ? 'learned' : ''}">
              <div class="between">
                <div>
                  <span class="word-title">${escapeHTML(v.word)}</span>
                  <span class="word-ipa">${escapeHTML(v.ipa)}</span>
                </div>
                <div class="row" style="gap:6px;">
                  <span class="pill pill-muted">${escapeHTML(v.pos)} · ${escapeHTML(v.level)}</span>
                  <button class="btn-icon" data-speak="${escapeHTML(v.word + '. ' + v.example)}" aria-label="Pronounce ${escapeHTML(v.word)}">🔊</button>
                </div>
              </div>
              <p class="word-def">${escapeHTML(v.definition)}</p>
              <p class="word-ex">“${escapeHTML(v.example)}”</p>
              <div class="word-footer">
                <span class="pill pill-indigo">${escapeHTML(v.collocation)}</span>
                <button class="btn btn-sm ${learned ? 'btn-emerald' : 'btn-secondary'}" data-learn-vocab="${v.id}">
                  ${learned ? '✓ Learned' : 'Mark Learned'}
                </button>
              </div>
            </article>
          `;
        }).join('')}
      </section>

      <!-- 3. 3 Daily Phrasal Verbs (from the 30 essential B1-B2 set) -->
      <div class="section-head">
        <h2>3 · Today’s 3 Phrasal Verbs</h2>
        <span class="section-sub">From the 30 essential B1–B2 set</span>
      </div>
      <section class="study-grid">
        ${dayData.phrasalVerbs.map(entry => {
          const pv = PV_MAP[entry.id];
          const learned = state.learnedPV.includes(pv.id);
          return `
            <article class="word-card ${learned ? 'learned' : ''}">
              <div class="between">
                <span class="word-title">${escapeHTML(pv.verb)}</span>
                <div class="row" style="gap:6px;">
                  <span class="pill ${entry.isNew ? 'pill-amber' : 'pill-muted'}">${entry.isNew ? 'New' : 'Reinforce'}</span>
                  <button class="btn-icon" data-speak="${escapeHTML(pv.verb + '. ' + pv.example)}" aria-label="Pronounce ${escapeHTML(pv.verb)}">🔊</button>
                </div>
              </div>
              <p class="word-def">${escapeHTML(pv.meaning)}</p>
              <p class="word-ex">“${escapeHTML(pv.example)}”</p>
              <div class="word-footer">
                <span class="pill pill-amber">Formal: ${escapeHTML(pv.formalEquivalent)}</span>
                <button class="btn btn-sm ${learned ? 'btn-emerald' : 'btn-secondary'}" data-learn-pv="${pv.id}">
                  ${learned ? '✓ Learned' : 'Mark Learned'}
                </button>
              </div>
            </article>
          `;
        }).join('')}
      </section>

      <!-- 4. Today's 2 Irregular Verbs -->
      ${ivList.length > 0 ? `
        <div class="section-head">
          <h2>4 · Today’s 2 Irregular Verbs</h2>
          <span class="section-sub">${ivLearnedToday}/2 marked · Base → Past → Participle</span>
        </div>
        <section class="study-grid">
          ${ivList.map(entry => {
            const iv = IV_MAP[entry.id];
            const learned = (state.learnedIV || []).includes(iv.id);
            return `
              <article class="word-card ${learned ? 'learned' : ''}">
                <div class="between">
                  <span class="word-title">${escapeHTML(iv.base)}</span>
                  <div class="row" style="gap:6px;">
                    <span class="pill ${entry.isNew ? 'pill-indigo' : 'pill-muted'}">${entry.isNew ? 'New' : 'Reinforce'}</span>
                    <button class="btn-icon" data-speak="${escapeHTML(`${iv.base}, ${iv.past}, ${iv.participle}. ${iv.pastExample}`)}" aria-label="Pronounce ${escapeHTML(iv.base)}">🔊</button>
                  </div>
                </div>
                <div class="verb-forms">
                  <div class="verb-form-pill"><span>V1 Base</span><strong>${escapeHTML(iv.base)}</strong></div>
                  <div class="verb-form-pill"><span>V2 Past</span><strong>${escapeHTML(iv.past)}</strong></div>
                  <div class="verb-form-pill"><span>V3 Participle</span><strong>${escapeHTML(iv.participle)}</strong></div>
                </div>
                <p class="word-def">${escapeHTML(iv.meaning)}</p>
                <p class="word-ex"><strong>Past:</strong> ${escapeHTML(iv.pastExample)}<br/><strong>Perfect/Passive:</strong> ${escapeHTML(iv.participleExample)}</p>
                <div class="word-footer">
                  <span class="section-sub">Irregular Verb</span>
                  <button class="btn btn-sm ${learned ? 'btn-emerald' : 'btn-secondary'}" data-learn-iv="${iv.id}">
                    ${learned ? '✓ Learned' : 'Mark Learned'}
                  </button>
                </div>
              </article>
            `;
          }).join('')}
        </section>
      ` : ''}

      <!-- 5. 4 Daily Verb Tense Exercises (2 Multiple Choice + Active Conjugation + Spot the Tense Error) -->
      ${tenseList.length > 0 ? `
        <div class="section-head">
          <h2>5 · Daily Verb Tense Exercises</h2>
          <span class="section-sub">${tenseList.length} varied drills · Choice, Active Typing & Error Spotting</span>
        </div>
        <section class="study-grid">
          ${tenseList.map((tq, idx) => {
            const ans = inlineTenseAnswers[tq.id];
            if (tq.kind === 'type_tense') {
              const draft = inlineTenseDrafts[tq.id] || '';
              const showHint = Boolean(inlineTenseHints[tq.id]);
              return `
                <article class="card stack" style="gap:10px;">
                  <div class="between">
                    <span class="pill pill-indigo">Exercise ${idx + 1} · ${escapeHTML(tq.tenseLabel)}</span>
                    ${ans ? `<span class="pill ${ans.isCorrect ? 'pill-emerald' : 'pill-rose'}">${ans.isCorrect ? '✓ Correct' : '✕ Saved to Mistakes'}</span>` : `<span class="pill pill-muted">Cue: ${escapeHTML(tq.timeCue)}</span>`}
                  </div>
                  <p style="margin:0;font-size:14.5px;font-weight:600;line-height:1.45;white-space:pre-line;">${escapeHTML(tq.prompt)}</p>
                  ${showHint && !ans ? `<div class="tip-box" style="font-size:13px;"><strong>Hint:</strong> ${escapeHTML(tq.hint)}</div>` : ''}
                  <div class="row" style="gap:8px;">
                    <input type="text" class="input" style="flex:1;min-width:150px;" placeholder="Type verb tense..." value="${escapeHTML(ans ? ans.typedValue : draft)}" data-tense-type-input="${tq.id}" ${ans ? 'disabled' : ''} autocomplete="off" autocapitalize="none" />
                    ${!ans ? `
                      <button class="btn btn-primary btn-sm" data-tense-type-check="${tq.id}">Check</button>
                      ${!showHint ? `<button class="btn btn-secondary btn-sm" data-tense-type-hint="${tq.id}">Hint</button>` : ''}
                    ` : ''}
                  </div>
                  ${ans ? `
                    <div class="feedback-box ${ans.isCorrect ? 'ok' : 'bad'}" style="font-size:13.5px;">
                      <strong>${ans.isCorrect ? `✓ "${escapeHTML(tq.displayAnswer)}"` : `✕ Answer: "${escapeHTML(tq.displayAnswer)}"`}</strong>
                      <div style="margin-top:3px;">${escapeHTML(tq.explanation)}</div>
                    </div>
                  ` : ''}
                </article>
              `;
            }

            if (tq.kind === 'spot_error') {
              return `
                <article class="card stack" style="gap:10px;">
                  <div class="between">
                    <span class="pill pill-rose">Exercise ${idx + 1} · ${escapeHTML(tq.tenseLabel)}</span>
                    ${ans ? `<span class="pill ${ans.isCorrect ? 'pill-emerald' : 'pill-rose'}">${ans.isCorrect ? '✓ Spotted!' : '✕ Saved to Mistakes'}</span>` : ''}
                  </div>
                  <p style="margin:0;font-size:14px;color:var(--text-muted);">${escapeHTML(tq.prompt)}</p>
                  <div class="spot-segments">
                    ${tq.segments.map((seg, segIdx) => {
                      let cls = 'spot-seg';
                      if (ans) {
                        if (segIdx === tq.errorIndex) cls += ' correct';
                        else if (segIdx === ans.selectedIdx) cls += ' wrong';
                      }
                      return `<button class="${cls}" data-spot-id="${tq.id}" data-spot-idx="${segIdx}" ${ans ? 'disabled' : ''}>${escapeHTML(seg)}</button>`;
                    }).join('')}
                  </div>
                  ${ans ? `
                    <div class="feedback-box ${ans.isCorrect ? 'ok' : 'bad'}" style="font-size:13.5px;">
                      <strong>Fix:</strong> “${escapeHTML(tq.correction)}”
                      <div style="margin-top:3px;">${escapeHTML(tq.explanation)}</div>
                    </div>
                  ` : ''}
                </article>
              `;
            }

            // Default: Multiple Choice (Exercises 1 & 2)
            return `
              <article class="card stack" style="gap:10px;">
                <div class="between">
                  <span class="pill pill-amber">Exercise ${idx + 1} · ${escapeHTML(tq.tenseLabel)}</span>
                  ${ans ? `<span class="pill ${ans.isCorrect ? 'pill-emerald' : 'pill-rose'}">${ans.isCorrect ? '✓ Correct' : '✕ Saved to Mistakes'}</span>` : ''}
                </div>
                <p style="margin:0;font-size:14.5px;font-weight:600;line-height:1.45;white-space:pre-line;">${escapeHTML(tq.prompt)}</p>
                <div class="tense-opts">
                  ${tq.options.map((opt, optIdx) => {
                    let cls = 'quiz-opt tense-opt';
                    if (ans) {
                      if (optIdx === tq.answer) cls += ' correct';
                      else if (optIdx === ans.selectedIdx) cls += ' wrong';
                    }
                    return `<button class="${cls}" data-tense-id="${tq.id}" data-tense-opt="${optIdx}" ${ans ? 'disabled' : ''}>${escapeHTML(opt)}</button>`;
                  }).join('')}
                </div>
                ${ans ? `<div class="feedback-box ${ans.isCorrect ? 'ok' : 'bad'}" style="font-size:13.5px;">${escapeHTML(tq.explanation)}</div>` : ''}
              </article>
            `;
          }).join('')}
        </section>
      ` : ''}

      <!-- 6. Daily Sentence Craft & Writing Practice -->
      ${w ? `
        <div class="section-head">
          <h2>6 · Sentence Craft</h2>
          <span class="section-sub">${escapeHTML(w.pillarName)}</span>
        </div>
        <section class="card stack" style="gap:12px;">
          <div class="between">
            <div class="row" style="gap:8px;">
              <span class="pill pill-emerald">${escapeHTML(w.pillarBadge)}</span>
              <strong style="font-size:16px;">${escapeHTML(w.title)}</strong>
            </div>
            ${writingDoneToday ? `<span class="pill pill-emerald">✓ Practiced</span>` : ''}
          </div>
          <p style="margin:0;line-height:1.5;font-size:14.5px;">${escapeHTML(w.rule)}</p>
          <div class="compare-grid" style="margin:0;">
            <div class="compare-box compare-b1">
              <span class="compare-label">Weak / Pitfall</span>
              ${escapeHTML(w.weak)}
            </div>
            <div class="compare-box compare-b2">
              <span class="compare-label">Polished Sentence</span>
              ${escapeHTML(w.strong)}
            </div>
          </div>

          <div class="writing-practice-box">
            <div style="font-size:13.5px;font-weight:600;margin-bottom:8px;white-space:pre-line;line-height:1.45;">✍️ ${escapeHTML(w.practicePrompt)}</div>
            <textarea id="writingPracticeInput" class="input writing-textarea" rows="2" placeholder="Write your polished sentence here...">${escapeHTML(wDraft)}</textarea>
            <div class="row" style="margin-top:8px;">
              <button class="btn btn-primary btn-sm" id="checkWritingBtn">Check My Sentence</button>
              <button class="btn btn-secondary btn-sm" id="showModelWritingBtn">Show Model Answer</button>
            </div>
            ${wRes ? `
              <div class="feedback-box ${wRes.status === 'great' ? 'ok' : 'bad'}" style="margin-top:10px;">
                <strong>${wRes.status === 'great' ? '✓ Nice craft!' : 'Almost there — quick tips:'}</strong>
                <ul style="margin:6px 0 6px;padding-left:18px;">
                  ${wRes.notes.map(n => `<li>${escapeHTML(n)}</li>`).join('')}
                </ul>
                <div style="font-size:13.5px;"><strong>Model sentence:</strong> ${escapeHTML(wRes.modelAnswer)}</div>
              </div>
            ` : ''}
          </div>
        </section>
      ` : ''}

      <section class="card between">
        <div>
          <strong>Ready to test Day ${dayData.day}?</strong>
          <div class="section-sub">Covers vocab, phrasal verbs, grammar & Sentence Craft.</div>
        </div>
        <button class="btn btn-primary" id="bottomQuizBtn">Start Daily Quiz</button>
      </section>
    </div>
  `;
}

// ==========================================
// VIEW 2: 60-DAY PATH
// ==========================================
function renderPath() {
  const completedCount = Object.keys(state.completedDays).length;
  const pct = Math.round((completedCount / 60) * 100);

  return `
    <div class="stack">
      <section class="card">
        <div class="between">
          <div>
            <h2 style="margin:0 0 4px;">2-Month B1 → B2 Roadmap</h2>
            <div class="section-sub">${completedCount} of 60 days completed (${pct}%) · Tap any day to study or review</div>
          </div>
          <span class="pill pill-indigo">300 Words · 30 Phrasal Verbs</span>
        </div>
      </section>

      ${STAGES.map(stage => {
        const stageDays = DAYS.filter(d => d.stageId === stage.id);
        const stageDone = stageDays.filter(d => state.completedDays[d.day]).length;
        return `
          <section class="card stage-card">
            <div class="between">
              <div>
                <div class="row" style="gap:8px;">
                  <span class="pill pill-indigo">${escapeHTML(stage.badge)}</span>
                  <strong style="font-size:16px;">${escapeHTML(stage.name)}</strong>
                </div>
                <div class="section-sub" style="margin-top:4px;">${escapeHTML(stage.subtitle)}</div>
              </div>
              <span class="pill pill-muted">${stageDone} / ${stageDays.length}</span>
            </div>

            <div class="day-grid">
              ${stageDays.map(d => {
                const done = state.completedDays[d.day];
                const isCurrent = d.day === state.currentDay;
                return `
                  <button class="day-tile ${done ? 'done' : isCurrent ? 'current' : ''}" data-open-day="${d.day}">
                    <span class="day-tile-num">
                      <span>Day ${d.day}</span>
                      <span>${done ? '✓' : isCurrent ? '●' : ''}</span>
                    </span>
                    <span class="day-tile-topic">${escapeHTML(d.lesson.title)}</span>
                  </button>
                `;
              }).join('')}
            </div>
          </section>
        `;
      }).join('')}
    </div>
  `;
}

// ==========================================
// VIEW 3: FIX MISTAKES
// ==========================================
function renderMistakes() {
  const allActive = getActiveMistakes('all');
  const filtered = getActiveMistakes(mistakeFilter);
  const fixed = getFixedMistakes();

  return `
    <div class="stack">
      <section class="card">
        <div class="between">
          <div>
            <h2 style="margin:0 0 4px;">Mistake Clinic</h2>
            <div class="section-sub">Get an item right twice in fresh exercises to mark it fixed.</div>
          </div>
          ${filtered.length > 0 ? `<button class="btn btn-rose" id="startMistakeDrillBtn">Fix ${Math.min(filtered.length, 8)} ${Math.min(filtered.length, 8) === 1 ? 'Mistake' : 'Mistakes'}</button>` : ''}
        </div>

        <div class="row" style="margin-top:14px;">
          <div class="segmented" role="tablist" style="flex-wrap:wrap;">
            ${['all', 'vocab', 'pv', 'tense', 'grammar', 'writing'].map(f => `
              <button class="${mistakeFilter === f ? 'active' : ''}" data-mistake-filter="${f}">
                ${f === 'all' ? `All (${allActive.length})` : f === 'vocab' ? 'Vocab' : f === 'pv' ? 'Phrasal Verbs' : f === 'tense' ? 'Tenses' : f === 'grammar' ? 'Grammar' : 'Writing'}
              </button>
            `).join('')}
          </div>
        </div>
      </section>

      ${filtered.length === 0 ? `
        <section class="card" style="text-align:center;padding:34px 20px;">
          <div style="font-size:34px;margin-bottom:8px;">✨</div>
          <strong style="font-size:17px;display:block;margin-bottom:6px;">
            ${allActive.length === 0 ? 'No active mistakes right now!' : 'No active mistakes in this category.'}
          </strong>
          <p class="section-sub" style="margin:0 auto 16px;max-width:420px;">
            Take your Daily Quiz or a Review Quiz—whenever you miss a word, phrasal verb, or grammar point, it appears here with extra exercises.
          </p>
          <button class="btn btn-primary btn-sm" id="goStudyTodayBtn">Go to Today’s Lesson</button>
        </section>
      ` : `
        <div class="stack" style="gap:10px;">
          ${filtered.map(m => {
            const typeLabel = m.type === 'vocab' ? 'Vocab' : m.type === 'pv' ? 'Phrasal Verb' : m.type === 'tense' ? 'Verb Tense' : m.type === 'writing' ? 'Writing' : 'Grammar';
            const pillClass = m.type === 'vocab' ? 'pill-indigo' : (m.type === 'pv' || m.type === 'tense') ? 'pill-amber' : m.type === 'writing' ? 'pill-emerald' : 'pill-muted';
            return `
              <div class="mistake-row">
                <div>
                  <div class="row" style="gap:8px;margin-bottom:4px;">
                    <span class="pill ${pillClass}">${typeLabel}</span>
                    <strong>${escapeHTML(m.label)}</strong>
                    <span class="section-sub">Day ${m.day}</span>
                  </div>
                  <div class="row" style="gap:10px;">
                    <span class="section-sub">Missed ${m.wrongCount}×</span>
                    <span class="dots" title="2 correct in a row to fix">
                      <span class="dot ${m.streakToFix >= 1 ? 'filled' : ''}"></span>
                      <span class="dot ${m.streakToFix >= 2 ? 'filled' : ''}"></span>
                      <span class="section-sub" style="margin-left:4px;">${m.streakToFix}/2 to fix</span>
                    </span>
                  </div>
                </div>
                <button class="btn btn-secondary btn-sm" data-practice-one="${escapeHTML(m.key)}">Drill</button>
              </div>
            `;
          }).join('')}
        </div>
      `}

      ${fixed.length > 0 ? `
        <section class="card">
          <div class="between" style="margin-bottom:10px;">
            <strong>Fixed Mistakes (${fixed.length})</strong>
            <span class="pill pill-emerald">Mastered ✓</span>
          </div>
          <div class="row" style="gap:8px;">
            ${fixed.slice(0, 24).map(m => `<span class="pill pill-emerald">✓ ${escapeHTML(m.label)}</span>`).join('')}
          </div>
        </section>
      ` : ''}
    </div>
  `;
}

// ==========================================
// VIEW 4: REVIEW (FLASHCARDS, PAST LESSONS, LEXICON)
// ==========================================
function getUnlockedMaxDay() {
  const completedDays = Object.keys(state.completedDays).map(Number);
  return Math.max(state.currentDay, state.viewingDay, ...completedDays, 1);
}

function rebuildFlashcardQueue() {
  const maxDay = getUnlockedMaxDay();
  const items = [];
  for (let d = 1; d <= maxDay; d++) {
    const dayObj = DAY_MAP[d];
    dayObj.vocab.forEach(v => {
      const key = `vocab:${v.id}`;
      const sr = state.flashcards[key];
      items.push({
        key,
        kind: 'Vocabulary',
        front: v.word,
        sub: `${v.pos} · ${v.ipa} · Day ${v.day}`,
        back: v.definition,
        extra: `Collocation: ${v.collocation}\n“${v.example}”`,
        speak: `${v.word}. ${v.example}`,
        dueAt: sr?.dueAt || 0,
      });
    });
  }
  // Include introduced phrasal verbs up to maxDay
  const seenPV = new Set();
  for (let d = 1; d <= maxDay; d++) {
    DAY_MAP[d].phrasalVerbs.forEach(entry => {
      if (seenPV.has(entry.id)) return;
      seenPV.add(entry.id);
      const pv = PV_MAP[entry.id];
      const key = `pv:${pv.id}`;
      const sr = state.flashcards[key];
      items.push({
        key,
        kind: 'Phrasal Verb',
        front: pv.verb,
        sub: `Formal: ${pv.formalEquivalent}`,
        back: pv.meaning,
        extra: `“${pv.example}”`,
        speak: `${pv.verb}. ${pv.example}`,
        dueAt: sr?.dueAt || 0,
      });
    });
  }

  // Include introduced irregular verbs up to maxDay
  const seenIV = new Set();
  for (let d = 1; d <= maxDay; d++) {
    (DAY_MAP[d].irregularVerbs || []).forEach(entry => {
      if (seenIV.has(entry.id)) return;
      seenIV.add(entry.id);
      const iv = IV_MAP[entry.id];
      const key = `iv:${iv.id}`;
      const sr = state.flashcards[key];
      items.push({
        key,
        kind: 'Irregular Verb',
        front: iv.base,
        sub: `Give Past (V2) & Participle (V3)`,
        back: `${iv.base} → ${iv.past} → ${iv.participle}`,
        extra: `${iv.meaning}\n“${iv.pastExample}”`,
        speak: `${iv.base}, ${iv.past}, ${iv.participle}. ${iv.pastExample}`,
        dueAt: sr?.dueAt || 0,
      });
    });
  }

  // Sort due cards first
  items.sort((a, b) => a.dueAt - b.dueAt);
  fcQueue = items;
  fcIndex = 0;
  fcFlipped = false;
}

function renderReview() {
  const maxDay = getUnlockedMaxDay();

  let bodyHTML = '';
  if (reviewSubTab === 'flashcards') {
    if (fcQueue.length === 0) rebuildFlashcardQueue();
    const card = fcQueue[fcIndex % fcQueue.length];
    bodyHTML = `
      <div class="flashcard-wrap">
        <div class="between">
          <span class="section-sub">Card ${(fcIndex % fcQueue.length) + 1} of ${fcQueue.length} (Days 1–${maxDay})</span>
          <button class="btn btn-secondary btn-sm" id="startReviewQuizBtn">Quick Review Quiz</button>
        </div>

        <div class="flashcard" id="flashcardEl" role="button" tabindex="0">
          <span class="pill ${card.kind === 'Phrasal Verb' ? 'pill-amber' : 'pill-indigo'}">${card.kind}</span>
          <div class="flashcard-word">${escapeHTML(card.front)}</div>
          <div class="flashcard-hint">${escapeHTML(card.sub)}</div>
          <button class="btn-icon" data-speak="${escapeHTML(card.speak)}" aria-label="Listen">🔊</button>

          ${fcFlipped ? `
            <div style="border-top:1px solid var(--border);padding-top:14px;width:100%;margin-top:6px;">
              <p style="font-size:16px;font-weight:600;margin:0 0 8px;">${escapeHTML(card.back)}</p>
              <p style="font-size:13.5px;color:var(--text-muted);white-space:pre-line;margin:0;line-height:1.5;">${escapeHTML(card.extra)}</p>
            </div>
          ` : `<div class="flashcard-hint" style="margin-top:10px;">Tap card to reveal meaning & example</div>`}
        </div>

        ${fcFlipped ? `
          <div class="row" style="justify-content:center;">
            <button class="btn btn-rose btn-sm" data-fc-rate="again">Again (10m)</button>
            <button class="btn btn-primary btn-sm" data-fc-rate="good">Good (1–3d)</button>
            <button class="btn btn-emerald btn-sm" data-fc-rate="easy">Easy (3d+)</button>
          </div>
        ` : `
          <div class="row" style="justify-content:center;">
            <button class="btn btn-primary" id="flipCardBtn">Show Answer</button>
          </div>
        `}
      </div>
    `;
  } else if (reviewSubTab === 'lessons') {
    const unlockedLessons = DAYS.slice(0, maxDay).reverse();
    bodyHTML = `
      <div class="between">
        <span class="section-sub">Showing Days 1–${maxDay} (most recent first)</span>
        <button class="btn btn-primary btn-sm" id="startReviewQuizBtn">Mixed Review Quiz (8 Qs)</button>
      </div>
      <div class="stack" style="gap:12px;">
        ${unlockedLessons.map(d => {
          const done = state.completedDays[d.day];
          return `
            <article class="card">
              <div class="between" style="margin-bottom:8px;">
                <div class="row" style="gap:8px;">
                  <span class="pill pill-indigo">Day ${d.day}</span>
                  <strong>${escapeHTML(d.lesson.title)}</strong>
                </div>
                <div class="row" style="gap:6px;">
                  ${done ? `<span class="pill pill-emerald">✓ ${done.score}/${done.total}</span>` : ''}
                  <button class="btn btn-secondary btn-sm" data-open-day="${d.day}">Open</button>
                </div>
              </div>
              <p style="margin:0 0 8px;font-size:14px;color:var(--text-muted);line-height:1.45;">${escapeHTML(d.lesson.explanation)}</p>
              <div class="tip-box"><strong>B2 Upgrade:</strong> ${escapeHTML(d.lesson.b2Upgrade)}</div>
            </article>
          `;
        }).join('')}
      </div>
    `;
  } else if (reviewSubTab === 'connectors') {
    const filteredDays = DAYS.filter(d => d.connector && (connectorFamilyFilter === 'all' || d.connector.familyId === connectorFamilyFilter));
    bodyHTML = `
      <div class="card stack" style="gap:10px;">
        <div>
          <h2 style="margin:0 0 4px;font-size:17px;">Connectors — The 4 Families</h2>
          <div class="section-sub">One connector per lesson (60 total), each with 2 real-world examples.</div>
        </div>
        <div class="study-grid">
          ${CONNECTOR_FAMILIES.map(f => `
            <div class="family-summary-card">
              <div class="between" style="margin-bottom:4px;">
                <span class="pill ${getConnectorPillClass(f.id)}">${escapeHTML(f.name)}</span>
                <span class="section-sub">${escapeHTML(f.badge)}</span>
              </div>
              <p style="margin:4px 0 6px;font-size:13.5px;line-height:1.45;">${escapeHTML(f.rule)}</p>
              <div class="connector-pattern" style="font-size:12px;">${escapeHTML(f.pattern)}</div>
            </div>
          `).join('')}
        </div>
        <div class="row" style="margin-top:4px;">
          <div class="segmented" style="flex-wrap:wrap;">
            <button class="${connectorFamilyFilter === 'all' ? 'active' : ''}" data-conn-fam="all">All (60)</button>
            ${CONNECTOR_FAMILIES.map(f => `
              <button class="${connectorFamilyFilter === f.id ? 'active' : ''}" data-conn-fam="${f.id}">${escapeHTML(f.short)}</button>
            `).join('')}
          </div>
        </div>
      </div>

      <div class="section-sub">Showing ${filteredDays.length} connectors</div>
      <div class="study-grid">
        ${filteredDays.map(d => {
          const c = d.connector;
          return `
            <article class="word-card">
              <div class="between">
                <div>
                  <span class="word-title">${escapeHTML(c.word)}</span>
                  <span class="section-sub" style="margin-left:6px;">Day ${d.day}</span>
                </div>
                <div class="row" style="gap:6px;">
                  <span class="pill ${getConnectorPillClass(c.familyId)}">${escapeHTML(c.familyShort)}</span>
                  <button class="btn-icon" data-speak="${escapeHTML(`${c.word}. ${c.examples[0]} ${c.examples[1]}`)}" aria-label="Listen">🔊</button>
                </div>
              </div>
              <div class="connector-pattern">${escapeHTML(c.pattern)}</div>
              <div class="connector-examples">
                <div class="connector-ex"><span class="connector-ex-num">1</span><span>${escapeHTML(c.examples[0])}</span></div>
                <div class="connector-ex"><span class="connector-ex-num">2</span><span>${escapeHTML(c.examples[1])}</span></div>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;
  } else if (reviewSubTab === 'writing') {
    bodyHTML = `
      <div class="card between">
        <div>
          <h2 style="margin:0 0 4px;font-size:17px;">8 Pillars of Strong Sentences</h2>
          <div class="section-sub">Master structure, punctuation, tense consistency, parallelism, and vivid action verbs.</div>
        </div>
        <button class="btn btn-primary btn-sm" id="startWritingQuizBtn">Writing Quiz (8 Qs)</button>
      </div>
      <div class="study-grid">
        ${WRITING_PILLARS.map(p => `
          <article class="word-card">
            <div class="between">
              <strong style="font-size:16px;">${escapeHTML(p.name)}</strong>
              <span class="pill pill-emerald">${escapeHTML(p.badge)}</span>
            </div>
            <p class="word-def">${escapeHTML(p.summary)}</p>
            <div class="tip-box" style="font-size:12.5px;"><strong>Formula:</strong> ${escapeHTML(p.formula)}</div>
            <p class="word-ex">${escapeHTML(p.example)}</p>
          </article>
        `).join('')}
      </div>
    `;
  } else {
    // Lexicon
    const q = lexiconQuery.trim().toLowerCase();
    const vocabList = (lexiconType === 'pv' || lexiconType === 'iv' ? [] : ALL_VOCAB)
      .filter(v => lexiconScope === 'all' || v.day <= maxDay)
      .filter(v => !q || v.word.toLowerCase().includes(q) || v.definition.toLowerCase().includes(q));

    const unlockedPVIds = new Set();
    const unlockedIVIds = new Set();
    for (let d = 1; d <= maxDay; d++) {
      DAY_MAP[d].phrasalVerbs.forEach(p => unlockedPVIds.add(p.id));
      (DAY_MAP[d].irregularVerbs || []).forEach(iv => unlockedIVIds.add(iv.id));
    }
    const pvList = (lexiconType === 'vocab' || lexiconType === 'iv' ? [] : PHRASAL_VERBS)
      .filter(p => lexiconScope === 'all' || unlockedPVIds.has(p.id))
      .filter(p => !q || p.verb.toLowerCase().includes(q) || p.meaning.toLowerCase().includes(q));

    const ivList = (lexiconType === 'vocab' || lexiconType === 'pv' ? [] : IRREGULAR_VERBS)
      .filter(iv => lexiconScope === 'all' || unlockedIVIds.has(iv.id))
      .filter(iv => !q || iv.base.toLowerCase().includes(q) || iv.past.toLowerCase().includes(q) || iv.participle.toLowerCase().includes(q) || iv.meaning.toLowerCase().includes(q));

    bodyHTML = `
      <div class="card stack" style="gap:12px;">
        <input type="search" id="lexiconSearch" class="input" placeholder="Search words, phrasal verbs, irregular verbs, or meanings..." value="${escapeHTML(lexiconQuery)}" />
        <div class="between">
          <div class="segmented" style="flex-wrap:wrap;">
            ${['all', 'vocab', 'pv', 'iv'].map(t => `
              <button class="${lexiconType === t ? 'active' : ''}" data-lex-type="${t}">
                ${t === 'all' ? 'All' : t === 'vocab' ? 'Vocab (300)' : t === 'pv' ? 'Phrasal Verbs (30)' : 'Irregular Verbs (60)'}
              </button>
            `).join('')}
          </div>
          <div class="segmented">
            <button class="${lexiconScope === 'unlocked' ? 'active' : ''}" data-lex-scope="unlocked">Unlocked</button>
            <button class="${lexiconScope === 'all' ? 'active' : ''}" data-lex-scope="all">All 60 Days</button>
          </div>
        </div>
      </div>

      <div class="section-sub">${vocabList.length} words · ${pvList.length} phrasal verbs · ${ivList.length} irregular verbs</div>
      <div class="study-grid">
        ${ivList.map(iv => `
          <article class="word-card">
            <div class="between">
              <span class="word-title">${escapeHTML(iv.base)} → ${escapeHTML(iv.past)} → ${escapeHTML(iv.participle)}</span>
              <button class="btn-icon" data-speak="${escapeHTML(`${iv.base}, ${iv.past}, ${iv.participle}`)}">🔊</button>
            </div>
            <p class="word-def">${escapeHTML(iv.meaning)}</p>
            <p class="word-ex">“${escapeHTML(iv.pastExample)}”</p>
          </article>
        `).join('')}
        ${pvList.map(pv => `
          <article class="word-card">
            <div class="between">
              <span class="word-title">${escapeHTML(pv.verb)}</span>
              <div class="row" style="gap:6px;">
                <span class="pill pill-amber">Phrasal Verb</span>
                <button class="btn-icon" data-speak="${escapeHTML(pv.verb + '. ' + pv.example)}">🔊</button>
              </div>
            </div>
            <p class="word-def">${escapeHTML(pv.meaning)}</p>
            <p class="word-ex">“${escapeHTML(pv.example)}”</p>
          </article>
        `).join('')}
        ${vocabList.slice(0, 60).map(v => `
          <article class="word-card">
            <div class="between">
              <div>
                <span class="word-title">${escapeHTML(v.word)}</span>
                <span class="word-ipa">${escapeHTML(v.ipa)}</span>
              </div>
              <div class="row" style="gap:6px;">
                <span class="pill pill-indigo">Day ${v.day}</span>
                <button class="btn-icon" data-speak="${escapeHTML(v.word + '. ' + v.example)}">🔊</button>
              </div>
            </div>
            <p class="word-def">${escapeHTML(v.definition)}</p>
            <p class="word-ex">“${escapeHTML(v.example)}”</p>
          </article>
        `).join('')}
      </div>
      ${vocabList.length > 60 ? `<div class="section-sub" style="text-align:center;">Showing first 60 matching words — refine search to filter further.</div>` : ''}
    `;
  }

  return `
    <div class="stack">
      <div class="between">
        <div class="segmented" style="flex-wrap:wrap;">
          <button class="${reviewSubTab === 'flashcards' ? 'active' : ''}" data-review-sub="flashcards">Flashcards</button>
          <button class="${reviewSubTab === 'lessons' ? 'active' : ''}" data-review-sub="lessons">Past Lessons</button>
          <button class="${reviewSubTab === 'connectors' ? 'active' : ''}" data-review-sub="connectors">Connectors</button>
          <button class="${reviewSubTab === 'writing' ? 'active' : ''}" data-review-sub="writing">Writing Guide</button>
          <button class="${reviewSubTab === 'lexicon' ? 'active' : ''}" data-review-sub="lexicon">Lexicon</button>
        </div>
      </div>
      ${bodyHTML}
    </div>
  `;
}

// ==========================================
// VIEW 5: PROGRESS & SETTINGS
// ==========================================
function renderProgress() {
  const daysDone = Object.keys(state.completedDays).length;
  const fixedCount = getFixedMistakes().length;
  const activeCount = getActiveMistakes().length;

  return `
    <div class="stack">
      <section class="stats-grid">
        <div class="stat-card">
          <span class="stat-val" style="color:var(--amber);">🔥 ${state.streak.count}</span>
          <span class="stat-lbl">Day Streak</span>
        </div>
        <div class="stat-card">
          <span class="stat-val" style="color:var(--accent);">${daysDone}/60</span>
          <span class="stat-lbl">Days Completed</span>
        </div>
        <div class="stat-card">
          <span class="stat-val">${state.learnedVocab.length}/300</span>
          <span class="stat-lbl">Words Learned</span>
        </div>
        <div class="stat-card">
          <span class="stat-val" style="color:var(--emerald);">${state.learnedPV.length}/30</span>
          <span class="stat-lbl">Phrasal Verbs</span>
        </div>
        <div class="stat-card">
          <span class="stat-val" style="color:var(--accent);">${(state.learnedIV || []).length}/60</span>
          <span class="stat-lbl">Irregular Verbs</span>
        </div>
      </section>

      <section class="card stack" style="gap:12px;">
        <h2 style="margin:0;font-size:17px;">Preferences</h2>
        <div class="between">
          <div>
            <strong>Appearance</strong>
            <div class="section-sub">Match iOS/iPadOS theme or pick manually</div>
          </div>
          <div class="segmented">
            ${['auto', 'light', 'dark'].map(t => `
              <button class="${state.settings.theme === t ? 'active' : ''}" data-set-theme="${t}">
                ${t[0].toUpperCase() + t.slice(1)}
              </button>
            `).join('')}
          </div>
        </div>
        <div class="between">
          <div>
            <strong>Pronunciation Accent</strong>
            <div class="section-sub">Used when tapping 🔊 speaker buttons</div>
          </div>
          <div class="segmented">
            <button class="${state.settings.voiceAccent === 'en-US' ? 'active' : ''}" data-set-accent="en-US">US English</button>
            <button class="${state.settings.voiceAccent === 'en-GB' ? 'active' : ''}" data-set-accent="en-GB">UK English</button>
          </div>
        </div>
      </section>

      <section class="card stack" style="gap:12px;">
        <h2 style="margin:0;font-size:17px;">Sync Between iPhone & iPad</h2>
        <p class="section-sub" style="margin:0;">
          Your progress stays 100% private on your device (works offline). Export a quick backup file to move or sync your progress between your iPhone and iPad.
        </p>
        <div class="row">
          <button class="btn btn-primary btn-sm" id="exportBtn">Export Progress JSON</button>
          <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
            Import Backup
            <input type="file" id="importInput" accept=".json,application/json" class="hidden" />
          </label>
          <button class="btn btn-secondary btn-sm" id="resetBtn" style="color:var(--rose);">Reset Progress</button>
        </div>
        <div class="section-sub">Mistakes tracked: ${activeCount} active · ${fixedCount} fixed</div>
      </section>

      <section class="card stack" style="gap:8px;">
        <h2 style="margin:0;font-size:17px;">Install on iPhone & iPad (Home Screen App)</h2>
        <ol style="margin:0;padding-left:20px;line-height:1.6;font-size:14.5px;color:var(--text-muted);">
          <li>Open this app URL in <strong>Safari</strong> on your iPhone or iPad.</li>
          <li>Tap the <strong>Share</strong> button (square with an up arrow).</li>
          <li>Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</li>
        </ol>
        <div class="tip-box">Once added, Fluency60 opens full-screen like a native app and works completely offline!</div>
      </section>
    </div>
  `;
}

// ==========================================
// QUIZ / MISTAKE DRILL MODAL
// ==========================================
function openQuiz({ title, mode, dayNum = null, questions }) {
  if (!questions || questions.length === 0) {
    showToast('No questions available yet.');
    return;
  }
  quizSession = {
    title,
    mode, // 'daily' | 'mistake' | 'review'
    dayNum,
    questions,
    index: 0,
    score: 0,
    answered: false,
    lastCorrect: false,
    selectedOpt: null,
    typedValue: '',
    showHint: false,
    missedCount: 0,
    graduatedCount: 0,
  };
  renderQuizDialog();
  const dialog = $('#quizDialog');
  if (!dialog.open) dialog.showModal();
}

function renderQuizDialog() {
  const s = quizSession;
  if (!s) return;
  const shell = $('#quizShell');

  if (s.index >= s.questions.length) {
    const pct = Math.round((s.score / s.questions.length) * 100);
    shell.innerHTML = `
      <div class="between">
        <strong id="quizTitle">${escapeHTML(s.title)}</strong>
        <button class="btn-icon" id="closeQuizBtn" aria-label="Close">✕</button>
      </div>
      <div style="text-align:center;padding:16px 6px;">
        <div style="font-size:44px;margin-bottom:8px;">${pct >= 80 ? '🎉' : '💪'}</div>
        <h2 style="margin:0 0 6px;">${s.score} / ${s.questions.length} Correct (${pct}%)</h2>
        <p class="section-sub" style="margin:0 0 16px;">
          ${s.mode === 'daily' ? `Day ${s.dayNum} completed!` : ''}
          ${s.graduatedCount > 0 ? ` ${s.graduatedCount} ${s.graduatedCount === 1 ? 'mistake' : 'mistakes'} officially fixed!` : ''}
          ${s.missedCount > 0 ? ` ${s.missedCount} missed ${s.missedCount === 1 ? 'item was' : 'items were'} saved to Fix Mistakes.` : ' Zero mistakes — awesome work!'}
        </p>
        <div class="row" style="justify-content:center;">
          ${s.mode === 'daily' && s.dayNum < 60 ? `<button class="btn btn-primary" id="advanceNextDayBtn">Continue to Day ${s.dayNum + 1}</button>` : ''}
          <button class="btn btn-secondary" id="finishQuizBtn">Done</button>
        </div>
      </div>
    `;
    $('#closeQuizBtn').onclick = closeQuiz;
    $('#finishQuizBtn').onclick = closeQuiz;
    const adv = $('#advanceNextDayBtn');
    if (adv) {
      adv.onclick = () => {
        state.viewingDay = s.dayNum + 1;
        saveState(state);
        closeQuiz();
      };
    }
    return;
  }

  const q = s.questions[s.index];
  const progressPct = Math.round((s.index / s.questions.length) * 100);

  shell.innerHTML = `
    <div class="between">
      <div>
        <div class="row" style="gap:8px;">
          <strong id="quizTitle" style="font-size:15px;">${escapeHTML(s.title)}</strong>
          <span class="pill pill-indigo">${s.index + 1} / ${s.questions.length}</span>
        </div>
      </div>
      <button class="btn-icon" id="closeQuizBtn" aria-label="Close quiz">✕</button>
    </div>

    <div style="height:6px;background:var(--surface-subtle);border-radius:999px;overflow:hidden;">
      <div style="height:100%;width:${progressPct}%;background:var(--accent);transition:width 0.25s;"></div>
    </div>

    <div>
      <span class="pill pill-muted" style="margin-bottom:8px;">${escapeHTML(q.badge)}</span>
      <p class="quiz-prompt">${escapeHTML(q.prompt)}</p>
    </div>

    ${q.mode === 'mcq' ? `
      <div class="quiz-options">
        ${q.options.map((opt, idx) => {
          let cls = 'quiz-opt';
          if (s.answered) {
            if (idx === q.answer) cls += ' correct';
            else if (idx === s.selectedOpt) cls += ' wrong';
          }
          return `<button class="${cls}" data-opt="${idx}" ${s.answered ? 'disabled' : ''}>${escapeHTML(opt)}</button>`;
        }).join('')}
      </div>
    ` : `
      <div class="stack" style="gap:10px;">
        ${s.showHint ? `<div class="tip-box"><strong>Hint:</strong> ${escapeHTML(q.hint)}</div>` : ''}
        <input type="text" id="typedAnswerInput" class="input" placeholder="Type your answer..." value="${escapeHTML(s.typedValue)}" ${s.answered ? 'disabled' : ''} autocomplete="off" autocapitalize="none" />
        ${!s.answered ? `
          <div class="row">
            <button class="btn btn-primary" id="submitTypedBtn">Check Answer</button>
            ${!s.showHint ? `<button class="btn btn-secondary btn-sm" id="showHintBtn">Show Hint</button>` : ''}
          </div>
        ` : ''}
      </div>
    `}

    ${s.answered ? `
      <div class="feedback-box ${s.lastCorrect ? 'ok' : 'bad'}">
        <strong>${s.lastCorrect ? '✓ Correct!' : `✕ Not quite — answer: ${escapeHTML(q.mode === 'mcq' ? q.options[q.answer] : q.answerText)}`}</strong>
        <div style="margin-top:4px;">${escapeHTML(q.explanation)}</div>
      </div>
      <div class="between">
        <button class="btn-icon" data-speak="${escapeHTML(q.mode === 'mcq' ? q.options[q.answer] : q.answerText)}" title="Listen">🔊</button>
        <button class="btn btn-primary" id="nextQuestionBtn">${s.index === s.questions.length - 1 ? 'See Results' : 'Next Question →'}</button>
      </div>
    ` : ''}
  `;

  $('#closeQuizBtn').onclick = closeQuiz;
  $$('[data-opt]', shell).forEach(btn => {
    btn.onclick = () => handleAnswer(Number(btn.dataset.opt));
  });

  const typedInput = $('#typedAnswerInput', shell);
  if (typedInput && !s.answered) {
    typedInput.focus();
    typedInput.oninput = e => { s.typedValue = e.target.value; };
    typedInput.onkeydown = e => { if (e.key === 'Enter') handleAnswer(s.typedValue); };
  }
  const submitTyped = $('#submitTypedBtn', shell);
  if (submitTyped) submitTyped.onclick = () => handleAnswer(s.typedValue);
  const hintBtn = $('#showHintBtn', shell);
  if (hintBtn) hintBtn.onclick = () => { s.showHint = true; renderQuizDialog(); };

  const nextBtn = $('#nextQuestionBtn', shell);
  if (nextBtn) {
    nextBtn.onclick = () => {
      s.index += 1;
      s.answered = false;
      s.selectedOpt = null;
      s.typedValue = '';
      s.showHint = false;
      if (s.index >= s.questions.length && s.mode === 'daily') {
        const d = DAY_MAP[s.dayNum];
        completeDay(
          state,
          s.dayNum,
          s.score,
          s.questions.length,
          d.vocab.map(v => v.id),
          d.phrasalVerbs.map(p => p.id),
          (d.irregularVerbs || []).map(iv => iv.id)
        );
      }
      renderQuizDialog();
    };
  }

  $$('[data-speak]', shell).forEach(btn => {
    btn.onclick = () => speakText(btn.dataset.speak, state.settings.voiceAccent, state.settings.speechRate);
  });
}

function handleAnswer(val) {
  const s = quizSession;
  if (!s || s.answered) return;
  const q = s.questions[s.index];
  s.answered = true;

  let isCorrect = false;
  if (q.mode === 'mcq') {
    s.selectedOpt = val;
    isCorrect = val === q.answer;
  } else {
    isCorrect = checkTypedAnswer(val, q.answerText);
  }

  s.lastCorrect = isCorrect;
  if (isCorrect) {
    s.score += 1;
    const mKey = q.mistakeKey || `${q.type}:${q.itemId}`;
    if (state.mistakes[mKey]?.status === 'active') {
      const graduated = recordMistakeSuccess(state, mKey);
      if (graduated) s.graduatedCount += 1;
    }
  } else {
    s.missedCount += 1;
    recordMistake(state, {
      type: q.type,
      itemId: q.itemId,
      day: q.day,
      label: q.label,
    });
  }

  renderQuizDialog();
}

function closeQuiz() {
  const dialog = $('#quizDialog');
  if (dialog.open) dialog.close();
  quizSession = null;
  render();
}

// ==========================================
// MAIN RENDER & EVENT BINDING
// ==========================================
function render() {
  applyTheme();
  updateChrome();
  const root = $('#mainContent');

  if (activeTab === 'today') root.innerHTML = renderToday();
  else if (activeTab === 'path') root.innerHTML = renderPath();
  else if (activeTab === 'mistakes') root.innerHTML = renderMistakes();
  else if (activeTab === 'review') root.innerHTML = renderReview();
  else if (activeTab === 'progress') root.innerHTML = renderProgress();

  bindViewEvents();
}

function bindViewEvents() {
  const root = $('#mainContent');

  // Speech buttons
  $$('[data-speak]', root).forEach(btn => {
    btn.onclick = e => {
      e.stopPropagation();
      speakText(btn.dataset.speak, state.settings.voiceAccent, state.settings.speechRate);
    };
  });

  // Today events
  const prevBtn = $('#prevDayBtn', root);
  if (prevBtn) prevBtn.onclick = () => { state.viewingDay = Math.max(1, state.viewingDay - 1); saveState(state); render(); };
  const nextBtn = $('#nextDayBtn', root);
  if (nextBtn) nextBtn.onclick = () => { state.viewingDay = Math.min(60, state.viewingDay + 1); saveState(state); render(); };
  const jumpCur = $('#jumpCurrentBtn', root);
  if (jumpCur) jumpCur.onclick = () => { state.viewingDay = state.currentDay; saveState(state); render(); };

  const startDaily = () => openQuiz({
    title: `Day ${state.viewingDay} Quiz`,
    mode: 'daily',
    dayNum: state.viewingDay,
    questions: buildDailyQuiz(state.viewingDay),
  });
  const qBtn1 = $('#startDailyQuizBtn', root);
  const qBtn2 = $('#bottomQuizBtn', root);
  if (qBtn1) qBtn1.onclick = startDaily;
  if (qBtn2) qBtn2.onclick = startDaily;

  const quickFix = $('#quickFixMistakesBtn', root);
  if (quickFix) quickFix.onclick = () => openQuiz({
    title: 'Fix Mistakes Drill',
    mode: 'mistake',
    questions: buildMistakeDrill(getActiveMistakes(), 6),
  });

  $$('[data-learn-vocab]', root).forEach(btn => {
    btn.onclick = () => {
      markVocabLearned(state, btn.dataset.learnVocab);
      render();
    };
  });
  $$('[data-learn-pv]', root).forEach(btn => {
    btn.onclick = () => {
      markPVLearned(state, btn.dataset.learnPv);
      render();
    };
  });
  $$('[data-learn-iv]', root).forEach(btn => {
    btn.onclick = () => {
      markIVLearned(state, btn.dataset.learnIv);
      render();
    };
  });

  // Inline 2 Daily Verb Tense Exercises
  $$('[data-tense-id]', root).forEach(btn => {
    btn.onclick = () => {
      const tId = btn.dataset.tenseId;
      const optIdx = Number(btn.dataset.tenseOpt);
      const dayData = DAY_MAP[state.viewingDay];
      const tq = (dayData.tenseExercises || []).find(t => t.id === tId);
      if (!tq || inlineTenseAnswers[tId]) return;
      const isCorrect = optIdx === tq.answer;
      inlineTenseAnswers[tId] = { selectedIdx: optIdx, isCorrect };
      const mKey = `tense:${tq.id}`;
      if (isCorrect) {
        if (state.mistakes[mKey]?.status === 'active') {
          recordMistakeSuccess(state, mKey);
        }
      } else {
        recordMistake(state, {
          type: 'tense',
          itemId: tq.id,
          day: tq.day,
          label: tq.topic,
        });
      }
      render();
    };
  });

  // Exercise 3: Active Conjugation (type-the-tense)
  $$('[data-tense-type-input]', root).forEach(inp => {
    const tId = inp.dataset.tenseTypeInput;
    inp.oninput = e => { inlineTenseDrafts[tId] = e.target.value; };
    inp.onkeydown = e => {
      if (e.key === 'Enter') {
        const checkBtn = root.querySelector(`[data-tense-type-check="${tId}"]`);
        if (checkBtn) checkBtn.click();
      }
    };
  });
  $$('[data-tense-type-hint]', root).forEach(btn => {
    btn.onclick = () => {
      inlineTenseHints[btn.dataset.tenseTypeHint] = true;
      render();
    };
  });
  $$('[data-tense-type-check]', root).forEach(btn => {
    btn.onclick = () => {
      const tId = btn.dataset.tenseTypeCheck;
      const dayData = DAY_MAP[state.viewingDay];
      const tq = (dayData.tenseExercises || []).find(t => t.id === tId);
      if (!tq || inlineTenseAnswers[tId]) return;
      const raw = (inlineTenseDrafts[tId] || '').trim();
      if (!raw) { showToast('Type your verb tense first.'); return; }
      const norm = s => s.toLowerCase().trim().replace(/\s+/g, ' ');
      const isCorrect = (tq.accept || [tq.displayAnswer]).some(a => norm(a) === norm(raw));
      inlineTenseAnswers[tId] = { typedValue: raw, isCorrect };
      const mKey = `tense:${tq.id}`;
      if (isCorrect) {
        if (state.mistakes[mKey]?.status === 'active') recordMistakeSuccess(state, mKey);
      } else {
        recordMistake(state, { type: 'tense', itemId: tq.id, day: tq.day, label: tq.topic });
      }
      render();
    };
  });

  // Exercise 4: Spot the Tense Error (tap faulty segment)
  $$('[data-spot-id]', root).forEach(btn => {
    btn.onclick = () => {
      const tId = btn.dataset.spotId;
      const segIdx = Number(btn.dataset.spotIdx);
      const dayData = DAY_MAP[state.viewingDay];
      const tq = (dayData.tenseExercises || []).find(t => t.id === tId);
      if (!tq || inlineTenseAnswers[tId]) return;
      const isCorrect = segIdx === tq.errorIndex;
      inlineTenseAnswers[tId] = { selectedIdx: segIdx, isCorrect };
      const mKey = `tense:${tq.id}`;
      if (isCorrect) {
        if (state.mistakes[mKey]?.status === 'active') recordMistakeSuccess(state, mKey);
      } else {
        recordMistake(state, { type: 'tense', itemId: tq.id, day: tq.day, label: tq.topic });
      }
      render();
    };
  });

  // Daily Sentence Craft rewrite practice
  const wInput = $('#writingPracticeInput', root);
  if (wInput) {
    wInput.oninput = e => { writingDrafts[state.viewingDay] = e.target.value; };
  }
  const checkWBtn = $('#checkWritingBtn', root);
  if (checkWBtn) {
    checkWBtn.onclick = () => {
      const dayData = DAY_MAP[state.viewingDay];
      const text = writingDrafts[state.viewingDay] || '';
      const res = evaluateSentencePractice(text, dayData.writing);
      writingFeedback[state.viewingDay] = res;
      if (res.status === 'great') {
        markWritingPracticed(state, state.viewingDay);
        showToast('Sentence Craft practiced ✓');
      }
      render();
    };
  }
  const modelWBtn = $('#showModelWritingBtn', root);
  if (modelWBtn) {
    modelWBtn.onclick = () => {
      const dayData = DAY_MAP[state.viewingDay];
      writingFeedback[state.viewingDay] = {
        status: 'great',
        notes: ['Compare your idea with the model sentence below, then try writing your own version!'],
        modelAnswer: dayData.writing.modelAnswer,
      };
      markWritingPracticed(state, state.viewingDay);
      render();
    };
  }

  // Open any day from Path or Past Lessons
  $$('[data-open-day]', root).forEach(btn => {
    btn.onclick = () => {
      state.viewingDay = Number(btn.dataset.openDay);
      saveState(state);
      switchTab('today');
    };
  });

  // Mistakes tab events
  $$('[data-mistake-filter]', root).forEach(btn => {
    btn.onclick = () => { mistakeFilter = btn.dataset.mistakeFilter; render(); };
  });
  const drillAllBtn = $('#startMistakeDrillBtn', root);
  if (drillAllBtn) {
    drillAllBtn.onclick = () => openQuiz({
      title: 'Fix Mistakes Clinic',
      mode: 'mistake',
      questions: buildMistakeDrill(getActiveMistakes(mistakeFilter), 8),
    });
  }
  $$('[data-practice-one]', root).forEach(btn => {
    btn.onclick = () => {
      const m = state.mistakes[btn.dataset.practiceOne];
      if (!m) return;
      openQuiz({
        title: `Fix: ${m.label}`,
        mode: 'mistake',
        questions: buildMistakeDrill([m], 1),
      });
    };
  });
  const goToday = $('#goStudyTodayBtn', root);
  if (goToday) goToday.onclick = () => switchTab('today');

  // Review tab events
  $$('[data-review-sub]', root).forEach(btn => {
    btn.onclick = () => {
      reviewSubTab = btn.dataset.reviewSub;
      if (reviewSubTab === 'flashcards') rebuildFlashcardQueue();
      render();
    };
  });
  $$('[data-conn-fam]', root).forEach(btn => {
    btn.onclick = () => {
      connectorFamilyFilter = btn.dataset.connFam;
      render();
    };
  });
  const fcEl = $('#flashcardEl', root);
  const flipBtn = $('#flipCardBtn', root);
  const doFlip = () => { fcFlipped = !fcFlipped; render(); };
  if (fcEl) fcEl.onclick = doFlip;
  if (flipBtn) flipBtn.onclick = doFlip;

  $$('[data-fc-rate]', root).forEach(btn => {
    btn.onclick = () => {
      const card = fcQueue[fcIndex % fcQueue.length];
      rateFlashcard(state, card.key, btn.dataset.fcRate);
      fcIndex += 1;
      fcFlipped = false;
      render();
    };
  });

  const revQuizBtn = $('#startReviewQuizBtn', root);
  if (revQuizBtn) {
    revQuizBtn.onclick = () => openQuiz({
      title: `Review Quiz (Days 1–${getUnlockedMaxDay()})`,
      mode: 'review',
      questions: buildReviewQuiz(getUnlockedMaxDay(), 'all', 8),
    });
  }
  const writingQuizBtn = $('#startWritingQuizBtn', root);
  if (writingQuizBtn) {
    writingQuizBtn.onclick = () => openQuiz({
      title: 'Sentence Craft Quiz',
      mode: 'review',
      questions: buildReviewQuiz(60, 'writing', 8),
    });
  }

  const lexSearch = $('#lexiconSearch', root);
  if (lexSearch) {
    lexSearch.oninput = e => {
      lexiconQuery = e.target.value;
      const pos = e.target.selectionStart;
      render();
      const el = $('#lexiconSearch');
      if (el) { el.focus(); el.setSelectionRange(pos, pos); }
    };
  }
  $$('[data-lex-type]', root).forEach(btn => {
    btn.onclick = () => { lexiconType = btn.dataset.lexType; render(); };
  });
  $$('[data-lex-scope]', root).forEach(btn => {
    btn.onclick = () => { lexiconScope = btn.dataset.lexScope; render(); };
  });

  // Progress / Settings events
  $$('[data-set-theme]', root).forEach(btn => {
    btn.onclick = () => {
      state.settings.theme = btn.dataset.setTheme;
      saveState(state);
      render();
    };
  });
  $$('[data-set-accent]', root).forEach(btn => {
    btn.onclick = () => {
      state.settings.voiceAccent = btn.dataset.setAccent;
      saveState(state);
      showToast(`Accent set to ${btn.dataset.setAccent === 'en-GB' ? 'UK' : 'US'} English`);
      render();
    };
  });

  const exportBtn = $('#exportBtn', root);
  if (exportBtn) {
    exportBtn.onclick = () => {
      const blob = new Blob([exportProgressJSON(state)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fluency60-backup-day${state.currentDay}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Progress backup downloaded!');
    };
  }

  const importInput = $('#importInput', root);
  if (importInput) {
    importInput.onchange = async e => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        state = importProgressJSON(text);
        showToast('Progress imported successfully!');
        render();
      } catch (err) {
        showToast('Could not import file — invalid backup.');
      }
    };
  }

  const resetBtn = $('#resetBtn', root);
  if (resetBtn) {
    resetBtn.onclick = () => {
      if (confirm('Reset all Fluency60 progress, streaks, and mistakes?')) {
        state = resetAllProgress();
        showToast('Progress reset.');
        render();
      }
    };
  }
}

// Navigation listeners
$$('[data-tab]').forEach(btn => {
  btn.onclick = () => switchTab(btn.dataset.tab);
});

// Register Service Worker for offline iPhone/iPad PWA support
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Initial render
render();
