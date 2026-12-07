import React, { useState, useRef, useEffect } from "react";
import { jsPDF } from "jspdf";

const SUBJECT_TOPICS = {
  Physics: [
    "Units and Measurements",
    "Kinematics",
    "Laws of Motion",
    "Work, Energy and Power",
    "Rotational Motion",
    "Gravitation",
    "Properties of Solids and Liquids",
    "Thermodynamics",
    "Kinetic Theory of Gases",
    "Oscillations and Waves",
    "Electrostatics",
    "Current Electricity",
    "Magnetic Effects of Current and Magnetism",
    "Electromagnetic Induction and Alternating Currents",
    "Electromagnetic Waves",
    "Ray and Wave Optics",
    "Dual Nature of Matter and Radiation",
    "Atoms and Nuclei",
    "Electronic Devices",
    "Communication Systems",
  ],
  Chemistry: [
    "Some Basic Concepts in Chemistry (Mole Concept)",
    "Atomic Structure",
    "Chemical Bonding and Molecular Structure",
    "Chemical Thermodynamics",
    "Solutions",
    "Chemical Equilibrium",
    "Ionic Equilibrium",
    "Redox Reactions and Electrochemistry",
    "Chemical Kinetics",
    "Surface Chemistry",
    "Classification of Elements and Periodicity",
    "General Principles of Metallurgy",
    "Hydrogen",
    "s-Block Elements (Alkali and Alkaline Earth Metals)",
    "p-Block Elements",
    "d- and f-Block Elements",
    "Coordination Compounds",
    "Environmental Chemistry",
    "Purification and Characterisation of Organic Compounds",
    "Basic Principles of Organic Chemistry",
    "Hydrocarbons",
    "Organic Compounds Containing Halogens",
    "Alcohols, Phenols and Ethers",
    "Aldehydes, Ketones and Carboxylic Acids",
    "Organic Compounds Containing Nitrogen",
    "Biomolecules",
  ],
  Mathematics: [
    "Sets, Relations and Functions",
    "Complex Numbers", 
    "Quadratic Equations",
    "Matrices and Determinants",
    "Permutations and Combinations",
    "Binomial Theorem",
    "Sequence and Series",
    "Limit, Continuity and Differentiability",
    "Integral Calculus",
    "Differential Equations",
    "Straight Lines",
    "Circles",
    "Conic Sections",
    "Three Dimensional Geometry",
    "Vector Algebra",
    "Statistics and Probability",
    "Trigonometry",
    "Mathematical Reasoning",
  ],
};

const SUBJECTS = Object.keys(SUBJECT_TOPICS);
// must match slug() in scripts/build-chapter-pages.mjs
const slugify = (x) => x.toLowerCase().replace(/\(.*?\)/g, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const chapterSlug = (subj, t) => `${slugify(subj)}-${slugify(t)}`;
const DIFFICULTIES = ["Easy", "Medium", "Hard", "Mixed"];

const SOURCES = [
  { id: "ai", label: "AI-generated" },
  { id: "mix", label: "PYQ + AI mix" },
  { id: "pyq", label: "Previous year only" },
];

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Keeps only well-formed previous year questions, so one bad entry in the
// bank file can never break a paper.
function cleanBank(raw) {
  const arr = Array.isArray(raw) ? raw : raw && Array.isArray(raw.questions) ? raw.questions : [];
  const seen = new Set();
  const out = [];
  arr.forEach((q, i) => {
    if (!q || typeof q !== "object") return;
    if (!SUBJECTS.includes(q.subject)) return;
    if (!SUBJECT_TOPICS[q.subject].includes(q.topic)) return;
    if (typeof q.question !== "string" || !q.question.trim()) return;
    if (q.type === "mcq") {
      if (!Array.isArray(q.options) || q.options.length < 2) return;
      if (!Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex >= q.options.length) return;
    } else if (q.type === "numerical") {
      if (q.correctValue === undefined || q.correctValue === null || String(q.correctValue).trim() === "") return;
    } else {
      return;
    }
    const id = String(q.id ?? `row${i}`);
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ ...q, id });
  });
  return out;
}

function sourceLabel(src) {
  if (!src) return "";
  if (typeof src === "string") return src;
  return [src.exam, src.year, src.session].filter(Boolean).join(" ");
}

// Chapter pages link here as /?subject=Physics&topic=Kinematics to preselect a chapter.
function readDeepLink() {
  try {
    const p = new URLSearchParams(window.location.search);
    const subject = p.get("subject");
    const topic = p.get("topic");
    if (SUBJECT_TOPICS[subject] && SUBJECT_TOPICS[subject].includes(topic)) return { subject, topic };
  } catch (_) {}
  return null;
}

export default function App() {
  const [deepLink] = useState(readDeepLink);
  const [selectedSubjects, setSelectedSubjects] = useState(deepLink ? [deepLink.subject] : ["Physics"]);
  const [selectedTopics, setSelectedTopics] = useState(
    deepLink ? { [deepLink.subject]: [deepLink.topic] } : { Physics: [...SUBJECT_TOPICS.Physics] }
  );
  const [openTopicPanel, setOpenTopicPanel] = useState(deepLink ? deepLink.subject : "Physics");
  const [difficulty, setDifficulty] = useState("Mixed");
  const [questionsPerSubject, setQuestionsPerSubject] = useState(5);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [selected, setSelected] = useState({});
  const [numericInput, setNumericInput] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [activeTab, setActiveTab] = useState(null);
  const source = "ai"; // AI-written questions only (PYQ options removed)
  const [pyqBank, setPyqBank] = useState([]);
  const [notice, setNotice] = useState(null);
  const resultsRef = useRef(null);
  const tabsRef = useRef(null);

  // Load the previous year question bank once. If the file is missing or
  // unreadable the app simply behaves as AI-only.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/pyq-bank.json", { cache: "no-cache" });
        if (!res.ok) return;
        if (!(res.headers.get("content-type") || "").includes("json")) return;
        const bank = cleanBank(await res.json());
        if (!cancelled) setPyqBank(bank);
      } catch (_) {
        /* no bank available */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function toggleSubject(subj) {
    setSelectedSubjects((prev) => {
      if (prev.includes(subj)) {
        const next = prev.filter((s) => s !== subj);
        setSelectedTopics((t) => {
          const copy = { ...t };
          delete copy[subj];
          return copy;
        });
        if (openTopicPanel === subj) setOpenTopicPanel(next[0] || null);
        return next;
      } else {
        setSelectedTopics((t) => ({ ...t, [subj]: [...SUBJECT_TOPICS[subj]] }));
        setOpenTopicPanel(subj);
        return [...prev, subj];
      }
    });
  }

  function toggleTopic(subj, topic) {
    setSelectedTopics((t) => {
      const current = t[subj] || [];
      const next = current.includes(topic)
        ? current.filter((x) => x !== topic)
        : [...current, topic];
      return { ...t, [subj]: next };
    });
  }

  function selectAllTopics(subj) {
    setSelectedTopics((t) => ({ ...t, [subj]: [...SUBJECT_TOPICS[subj]] }));
  }

  function clearTopics(subj) {
    setSelectedTopics((t) => ({ ...t, [subj]: [] }));
  }

  const totalQuestions = selectedSubjects.length * (Number(questionsPerSubject) || 0);

  async function handleGenerate() {
    if (selectedSubjects.length === 0) {
      setError("Select at least one subject.");
      return;
    }
    for (const subj of selectedSubjects) {
      if (!selectedTopics[subj] || selectedTopics[subj].length === 0) {
        setError(`Select at least one topic for ${subj}.`);
        return;
      }
    }
    if (!questionsPerSubject || questionsPerSubject < 1) {
      setError("Enter a valid number of questions per subject (1 or more).");
      return;
    }

    setLoading(true);
    setError(null);
    setNotice(null);
    setQuestions([]);
    setSelected({});
    setNumericInput({});
    setSubmitted(false);

    try {
      const count = Math.min(Math.max(Math.round(Number(questionsPerSubject) || 1), 1), 25);
      const notes = [];
      let partialMsg = null;

      // 1) Previous year questions from the bank (not used for "AI-generated")
      const pyqBySubject = {};
      const aiNeed = {};
      const aiRequests = [];
      for (const subj of selectedSubjects) {
        let picked = [];
        if (source !== "ai") {
          const topicSet = new Set(selectedTopics[subj]);
          const pool = shuffle(
            pyqBank.filter(
              (q) =>
                q.subject === subj &&
                topicSet.has(q.topic) &&
                (difficulty === "Mixed" || !q.difficultyTag || q.difficultyTag === difficulty)
            )
          );
          const want = source === "pyq" ? count : Math.ceil(count / 2);
          picked = pool.slice(0, want);
          if (source === "pyq" && picked.length < count) {
            notes.push(
              `${subj}: only ${picked.length} previous year question${picked.length === 1 ? "" : "s"} available for the selected topics (you asked for ${count}).`
            );
          }
          if (source === "mix" && picked.length < want) {
            notes.push(`${subj}: few previous year questions are available for these topics yet, so more of them are AI-written.`);
          }
        }
        pyqBySubject[subj] = picked;
        aiNeed[subj] = source === "pyq" ? 0 : count - picked.length;
        if (aiNeed[subj] > 0) {
          aiRequests.push({ name: subj, topics: selectedTopics[subj], count: aiNeed[subj] });
        }
      }
      const pyqTotal = Object.values(pyqBySubject).reduce((n, a) => n + a.length, 0);
      if (source === "pyq" && pyqTotal === 0) {
        throw new Error(
          "No previous year questions are available yet for the selected topics. Choose \u201cPYQ + AI mix\u201d or \u201cAI-generated\u201d instead."
        );
      }

      // 2) AI-written questions for whatever is still needed
      let aiQuestions = [];
      if (aiRequests.length > 0) {
        try {
          const response = await fetch("/api/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ subjects: aiRequests, difficulty, questionsPerSubject: count }),
          });
          const data = await response.json();
          if (!response.ok || data.error) {
            throw new Error(data.error || `Request failed (${response.status})`);
          }
          if (!Array.isArray(data.questions) || data.questions.length === 0) {
            throw new Error("No questions returned.");
          }
          aiQuestions = data.questions;
          if (Array.isArray(data.partialErrors) && data.partialErrors.length > 0) {
            partialMsg = `Some sections had trouble generating: ${data.partialErrors.join(" | ")}`;
          }
        } catch (aiErr) {
          if (pyqTotal === 0) throw aiErr;
          partialMsg = `AI questions could not be generated (${aiErr.message}), so this paper only has previous year questions.`;
        }
      }

      // 3) Combine per subject, with unique ids and an origin tag
      const combined = [];
      for (const subj of selectedSubjects) {
        const fromBank = pyqBySubject[subj].map((q) => ({ ...q, id: `pyq_${q.id}`, origin: "pyq", subject: subj }));
        const fromAi = aiQuestions
          .filter((q) => q.subject === subj)
          .slice(0, aiNeed[subj])
          .map((q, i) => ({ ...q, id: `${subj}_ai_${i}`, origin: "ai", subject: subj }));
        combined.push(...shuffle([...fromBank, ...fromAi]));
      }
      if (combined.length === 0) throw new Error("No questions returned.");

      const safeQuestions = combined;
      setQuestions(safeQuestions);
      setActiveTab(safeQuestions[0]?.subject ?? null);
      setNotice(notes.length > 0 ? notes.join(" ") : null);
      if (partialMsg) setError(partialMsg);
      setTimeout(() => {
        resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    } catch (e) {
      let msg = "Unknown error.";
      try {
        msg = e && e.message ? e.message : String(e);
      } catch (_) {
        msg = String(e);
      }
      console.error("JEE generator error:", e);
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  function selectMcq(qid, idx) {
    if (submitted) return;
    setSelected((s) => ({ ...s, [qid]: idx }));
  }

  function clearAnswer(qid) {
    if (submitted) return;
    setSelected((s) => {
      const copy = { ...s };
      delete copy[qid];
      return copy;
    });
    setNumericInput((n) => {
      const copy = { ...n };
      delete copy[qid];
      return copy;
    });
  }

  function isCorrect(q) {
    if (q.type === "mcq") return selected[q.id] === q.correctIndex;
    const userVal = (numericInput[q.id] ?? "").trim();
    return userVal !== "" && userVal === String(q.correctValue).trim();
  }

  function handleSubmitTest() {
    setSubmitted(true);
    setTimeout(() => {
      resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  function handleRetake() {
    setSelected({});
    setNumericInput({});
    setSubmitted(false);
  }

  function isAttempted(q) {
    return q.type === "mcq"
      ? selected[q.id] !== undefined
      : (numericInput[q.id] ?? "").trim() !== "";
  }

  const attemptedCount = questions.filter(isAttempted).length;
  const hasPyq = questions.some((q) => q.origin === "pyq");
  const availablePyq = pyqBank.filter(
    (q) => selectedSubjects.includes(q.subject) && (selectedTopics[q.subject] || []).includes(q.topic)
  ).length;

  const correctCount = submitted ? questions.filter((q) => isCorrect(q)).length : 0;
  const totalMarks = submitted
    ? questions.reduce((sum, q) => {
        const attempted = q.type === "mcq" ? selected[q.id] !== undefined : (numericInput[q.id] ?? "").trim() !== "";
        if (!attempted) return sum;
        return sum + (isCorrect(q) ? 4 : -1);
      }, 0)
    : 0;

  // Group the generated questions by subject (in the order they were generated),
  // so changing the form after generating never makes questions disappear.
  const generatedSubjects = [...new Set(questions.map((q) => q.subject))];
  const sections = generatedSubjects.map((subj) => ({
    subject: subj,
    items: questions.filter((q) => q.subject === subj),
  }));

  function switchTab(subj) {
    setActiveTab(subj);
    setTimeout(() => {
      tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 30);
  }

  function downloadPdf() {
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 48;
    const maxWidth = pageWidth - margin * 2;
    let y = margin;

    function ensureSpace(lineHeight) {
      if (y + lineHeight > pageHeight - margin) {
        doc.addPage();
        y = margin;
      }
    }

    function writeText(text, { fontSize = 11, bold = false, indent = 0, spaceAfter = 6 } = {}) {
      doc.setFontSize(fontSize);
      doc.setFont("helvetica", bold ? "bold" : "normal");
      const lines = doc.splitTextToSize(text, maxWidth - indent);
      const lineHeight = fontSize * 1.35;
      lines.forEach((line) => {
        ensureSpace(lineHeight);
        doc.text(line, margin + indent, y);
        y += lineHeight;
      });
      y += spaceAfter;
    }

    writeText("JEE Main Practice Paper", { fontSize: 18, bold: true, spaceAfter: 4 });
    writeText(`Subjects: ${generatedSubjects.join(", ")}    Difficulty: ${difficulty}`, { fontSize: 10, spaceAfter: 2 });
    writeText(`Marking scheme: +4 for correct, -1 for incorrect`, { fontSize: 10, spaceAfter: 16 });

    let qNum = 0;
    sections.forEach((sec) => {
      if (sec.subject) {
        writeText(sec.subject.toUpperCase(), { fontSize: 13, bold: true, spaceAfter: 8 });
      }
      sec.items.forEach((q) => {
        qNum += 1;
        const pyqNote = q.origin === "pyq" ? `  [PYQ ${sourceLabel(q.source)}]`.replace(/\s+\]/, "]") : "";
        writeText(`Q${qNum}. [${q.difficultyTag || "Medium"}]${pyqNote}`, { fontSize: 11, bold: true, spaceAfter: 2 });
        writeText(q.question, { fontSize: 11, spaceAfter: 4 });
        if (q.type === "mcq" && Array.isArray(q.options)) {
          q.options.forEach((opt, idx) => {
            writeText(`(${String.fromCharCode(65 + idx)})  ${opt}`, { fontSize: 10.5, indent: 14, spaceAfter: 2 });
          });
          y += 8;
        } else {
          writeText("Answer: _______________________", { fontSize: 10.5, indent: 14, spaceAfter: 12 });
        }
      });
    });

    doc.addPage();
    y = margin;
    writeText("Answer Key & Explanations", { fontSize: 16, bold: true, spaceAfter: 12 });

    qNum = 0;
    sections.forEach((sec) => {
      if (sec.subject) {
        writeText(sec.subject.toUpperCase(), { fontSize: 13, bold: true, spaceAfter: 8 });
      }
      sec.items.forEach((q) => {
        qNum += 1;
        const answerText =
          q.type === "mcq"
            ? `(${String.fromCharCode(65 + q.correctIndex)})  ${q.options[q.correctIndex]}`
            : `${q.correctValue}`;
        writeText(`Q${qNum}. Correct Answer: ${answerText}`, { fontSize: 11, bold: true, spaceAfter: 2 });
        writeText(`Explanation: ${q.explanation || "—"}`, { fontSize: 10.5, spaceAfter: 12 });
      });
    });

    const safeSubjects = generatedSubjects.join("_").replace(/[^a-z0-9_]+/gi, "").slice(0, 40);
    doc.save(`JEE_${safeSubjects || "Exam"}.pdf`);
  }

  return (
    <div className="jee-root">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,800&family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&display=swap');

        * { box-sizing: border-box; }
        html, body, #root { height: 100%; margin: 0; }

        .jee-root {
          --bg: #0f131c;
          --card: #161b27;
          --card-border: #252c3d;
          --field: #0f131c;
          --border: #2a3247;
          --text: #eef1f7;
          --text-soft: #aab4c8;
          --text-faint: #8590a6;
          --accent: #e9edf5;
          --accent-strong: #ffffff;
          --accent-bg: rgba(233, 237, 245, 0.08);
          --danger: #ff7b72;
          --danger-bg: rgba(255, 123, 114, 0.13);
          --green: #4ade80;
          --green-bg: rgba(74, 222, 128, 0.13);
          --amber: #ffb84d;
          --amber-bg: rgba(255, 184, 77, 0.13);
          --display: 'Bricolage Grotesque', 'Atkinson Hyperlegible', system-ui, sans-serif;
          --body: 'Atkinson Hyperlegible', system-ui, -apple-system, 'Segoe UI', sans-serif;
          font-family: var(--body);
          color: var(--text);
          background: var(--bg);
          min-height: 100vh;
          padding: 40px 20px 72px;
          position: relative;
          -webkit-font-smoothing: antialiased;
        }
        .jee-root :focus-visible { outline: 2px solid #ffffff; outline-offset: 2px; }
        .jee-shell { max-width: 820px; margin: 0 auto; position: relative; }

        /* Each subject keeps its own colour everywhere it appears */
        [data-subject="Physics"] { --sub: #7aa2ff; --sub-bg: rgba(122, 162, 255, 0.14); }
        [data-subject="Chemistry"] { --sub: #3fd8a6; --sub-bg: rgba(63, 216, 166, 0.13); }
        [data-subject="Mathematics"] { --sub: #ffb84d; --sub-bg: rgba(255, 184, 77, 0.14); }

        .jee-title {
          font-family: var(--display);
          font-weight: 800;
          font-size: 44px;
          line-height: 1.05;
          letter-spacing: -0.025em;
          margin: 0 0 12px;
          max-width: 15em;
          color: var(--text);
        }
        .jee-lede {
          font-size: 17px;
          line-height: 1.6;
          color: var(--text-soft);
          margin: 0 0 30px;
          max-width: 36em;
        }

        .jee-form {
          background: var(--card);
          border-radius: 18px;
          padding: 26px 26px 24px;
          border: 1px solid var(--card-border);
          margin-bottom: 34px;
        }
        .jee-row { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px; }
        .jee-field label,
        .jee-field-block label {
          display: block;
          font-size: 14px;
          font-weight: 700;
          color: var(--text);
          margin-bottom: 9px;
        }
        .jee-field select,
        .jee-field input[type="number"] {
          width: 100%;
          font-family: var(--body);
          font-size: 16px;
          color: var(--text);
          background: var(--field);
          border: 1px solid var(--border);
          border-radius: 10px;
          padding: 11px 13px;
          outline: none;
          transition: border-color 0.15s ease;
        }
        .jee-field select:focus,
        .jee-field input[type="number"]:focus { border-color: #ffffff; }
        .jee-field-full { grid-column: 1 / -1; }
        .jee-field-block { margin-bottom: 20px; }

        /* Subjects: three large tiles */
        .jee-subject-chips { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
        .jee-chip {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 3px;
          min-width: 0;
          text-align: left;
          font-family: var(--body);
          color: var(--text-soft);
          background: var(--field);
          border: 1px solid var(--border);
          border-left: 5px solid var(--sub);
          border-radius: 12px;
          padding: 13px 14px;
          cursor: pointer;
          transition: background 0.15s ease, border-color 0.15s ease;
        }
        .jee-chip-name { font-family: var(--display); font-weight: 800; font-size: 19px; letter-spacing: -0.01em; color: var(--text); }
        .jee-chip-meta { font-size: 13px; color: var(--text-faint); }
        .jee-chip:hover { border-color: var(--sub); border-left-color: var(--sub); }
        .jee-chip.active { background: var(--sub-bg); border-color: var(--sub); }
        .jee-chip.active .jee-chip-meta { color: var(--text-soft); }
        .jee-chip:not(.active) .jee-chip-name { color: var(--text-soft); }

        .jee-topic-panel {
          border: 1px solid var(--border);
          border-left: 5px solid var(--sub);
          border-radius: 12px;
          margin-bottom: 12px;
          overflow: hidden;
          background: var(--field);
        }
        .jee-topic-panel-head {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          background: transparent;
          border: none;
          color: var(--text);
          font-family: var(--body);
          font-size: 15px;
          font-weight: 700;
          padding: 13px 15px;
          cursor: pointer;
        }
        .jee-topic-count { font-size: 13px; font-weight: 400; color: var(--text-faint); }
        .jee-topic-body { padding: 0 15px 15px; }
        .jee-topic-actions { display: flex; gap: 16px; margin-bottom: 8px; }
        .jee-link-btn {
          background: transparent;
          border: none;
          color: var(--sub);
          font-family: var(--body);
          font-size: 14px;
          font-weight: 700;
          cursor: pointer;
          padding: 2px 0;
        }
        .jee-link-btn:hover { text-decoration: underline; }
        .jee-topic-list {
          max-height: 210px;
          overflow-y: auto;
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 2px 14px;
          padding-right: 4px;
        }
        .jee-topic-item {
          display: flex;
          align-items: flex-start;
          gap: 9px;
          font-size: 14.5px;
          color: var(--text-soft);
          padding: 5px 2px;
          cursor: pointer;
          line-height: 1.4;
        }
        .jee-topic-item:hover { color: var(--text); }
        .jee-topic-item input { margin-top: 3px; accent-color: var(--sub); cursor: pointer; width: 16px; height: 16px; flex: none; }

        .jee-total-hint { font-size: 14px; color: var(--text-faint); }

        .jee-generate-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin-top: 22px; flex-wrap: wrap; }
        .jee-error {
          font-size: 14px;
          color: #ffc2bd;
          line-height: 1.5;
          word-break: break-word;
          background: var(--danger-bg);
          border: 1px solid rgba(255, 123, 114, 0.3);
          border-radius: 10px;
          padding: 10px 12px;
          margin-top: 14px;
        }
        .jee-generate-btn {
          font-family: var(--display);
          font-weight: 800;
          font-size: 17px;
          color: #0f131c;
          background: #eef1f7;
          border: none;
          border-radius: 12px;
          padding: 14px 28px;
          cursor: pointer;
          white-space: nowrap;
          transition: background 0.15s ease, transform 0.1s ease;
        }
        .jee-generate-btn:hover:not(:disabled) { background: #ffffff; }
        .jee-generate-btn:active:not(:disabled) { transform: scale(0.98); }
        .jee-generate-btn:disabled { opacity: 0.5; cursor: default; }

        .jee-notice {
          font-size: 14px;
          color: var(--text-soft);
          line-height: 1.5;
          background: var(--accent-bg);
          border: 1px solid var(--border);
          border-radius: 10px;
          padding: 10px 12px;
          margin-top: 14px;
        }

        /* Subject tabs, coloured per subject */
        .jee-tabs { display: flex; gap: 10px; overflow-x: auto; scroll-margin-top: 12px; padding-bottom: 4px; }
        .jee-tab {
          flex: 1 1 0;
          min-width: 120px;
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 1px;
          background: var(--card);
          border: 1px solid var(--card-border);
          border-top: 4px solid var(--sub);
          border-radius: 12px;
          color: var(--text-soft);
          font-family: var(--body);
          padding: 10px 14px 11px;
          cursor: pointer;
          transition: background 0.15s ease, border-color 0.15s ease;
        }
        .jee-tab:hover { border-color: var(--sub); }
        .jee-tab.active { background: var(--sub-bg); border-color: var(--sub); }
        .jee-tab-name { font-family: var(--display); font-size: 17px; font-weight: 800; color: var(--text); }
        .jee-tab:not(.active) .jee-tab-name { color: var(--text-soft); }
        .jee-tab-meta { font-size: 13px; color: var(--text-faint); }
        .jee-tab.active .jee-tab-meta { color: var(--text-soft); }
        .jee-tab-nav { display: flex; justify-content: space-between; align-items: center; }

        .jee-results { display: flex; flex-direction: column; gap: 18px; }
        .jee-section { display: flex; flex-direction: column; gap: 16px; }
        .jee-section-header { font-family: var(--display); font-weight: 800; font-size: 15px; color: var(--sub); padding: 4px 2px; margin: 6px 0 2px; }

        /* Question card: the card takes its subject's colour */
        .jee-card {
          --accent: var(--sub, #e9edf5);
          --accent-strong: var(--sub, #ffffff);
          --accent-bg: var(--sub-bg, rgba(233, 237, 245, 0.08));
          background: var(--card);
          border-radius: 16px;
          padding: 22px 26px 20px;
          border: 1px solid var(--card-border);
          border-left: 5px solid var(--sub, var(--card-border));
        }
        .jee-card-head { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; flex-wrap: wrap; }
        .jee-qnum { font-family: var(--display); font-weight: 800; font-size: 24px; letter-spacing: -0.01em; color: var(--text); }
        .jee-tag {
          font-size: 13px;
          padding: 2px 10px;
          border-radius: 20px;
          font-weight: 700;
        }
        .jee-tag-easy { background: var(--green-bg); color: var(--green); }
        .jee-tag-medium { background: var(--amber-bg); color: var(--amber); }
        .jee-tag-hard { background: var(--danger-bg); color: var(--danger); }
        .jee-tag-pyq { background: var(--accent-bg); color: var(--accent-strong); }
        .jee-tag-ai { background: rgba(255,255,255,0.07); color: var(--text-soft); }
        .jee-source-hint { margin: 8px 0 0; font-size: 14px; color: var(--text-faint); line-height: 1.5; }
        .jee-marks { margin-left: auto; font-size: 14px; color: var(--text-faint); font-variant-numeric: tabular-nums; }
        .jee-card-foot { display: flex; justify-content: flex-start; margin-top: 8px; }
        .jee-clear-btn {
          font-family: var(--body);
          font-size: 14px;
          color: var(--text-soft);
          background: transparent;
          border: 1px solid var(--border);
          border-radius: 20px;
          padding: 5px 14px;
          cursor: pointer;
          transition: color 0.15s ease, border-color 0.15s ease;
        }
        .jee-clear-btn:hover:not(:disabled) { color: var(--danger); border-color: var(--danger); }
        .jee-clear-btn:disabled { opacity: 0.4; cursor: default; }

        .jee-question-text { font-size: 18px; line-height: 1.65; margin: 4px 0 18px; color: var(--text); max-width: 46em; }

        .jee-options { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; }
        .jee-option {
          display: flex;
          align-items: center;
          gap: 14px;
          cursor: pointer;
          padding: 9px 12px;
          border: 1px solid transparent;
          border-radius: 12px;
          transition: background 0.12s ease, border-color 0.12s ease;
        }
        .jee-option:hover { background: rgba(255,255,255,0.04); }
        .jee-option:has(.jee-bubble.filled) { background: var(--accent-bg); border-color: var(--accent); }
        .jee-option:hover .jee-bubble:not(.filled) { border-color: var(--accent); }
        /* OMR-style bubble: it fills in when you choose it */
        .jee-bubble {
          flex: none;
          width: 32px;
          height: 32px;
          border-radius: 50%;
          border: 2px solid var(--text-faint);
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: var(--display);
          font-size: 14px;
          font-weight: 800;
          color: var(--text-soft);
          transition: background 0.12s ease, border-color 0.12s ease;
        }
        .jee-bubble.filled { background: var(--accent); border-color: var(--accent); color: #0f131c; }
        .jee-bubble.correct { background: var(--green); border-color: var(--green); color: #0f131c; }
        .jee-bubble.wrong { background: var(--danger); border-color: var(--danger); color: #0f131c; }
        .jee-option-text { font-size: 17px; line-height: 1.45; color: var(--text); }

        .jee-numeric-row { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }
        .jee-numeric-label { font-size: 15px; font-weight: 700; color: var(--text-soft); }
        .jee-numeric-input {
          font-family: var(--display);
          font-size: 20px;
          font-weight: 800;
          font-variant-numeric: tabular-nums;
          color: var(--text);
          background: var(--field);
          border: 2px solid var(--border);
          border-radius: 10px;
          padding: 9px 14px;
          width: 150px;
          outline: none;
        }
        .jee-numeric-input:focus { border-color: var(--accent); }
        .jee-numeric-input.correct { border-color: var(--green); background: var(--green-bg); color: var(--green); }
        .jee-numeric-input.wrong { border-color: var(--danger); background: var(--danger-bg); color: var(--danger); }

        .jee-toolbar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; margin-bottom: 6px; }
        .jee-attempted { font-size: 15px; font-weight: 700; color: var(--text); font-variant-numeric: tabular-nums; }
        .jee-toolbar-actions { display: flex; gap: 8px; flex-wrap: wrap; }
        .jee-secondary-btn {
          font-family: var(--body);
          font-size: 14.5px;
          font-weight: 700;
          color: var(--text);
          background: var(--card);
          border: 1px solid var(--border);
          border-radius: 20px;
          padding: 9px 16px;
          cursor: pointer;
          transition: border-color 0.15s ease;
        }
        .jee-secondary-btn:hover { border-color: #ffffff; }

        .jee-score-panel {
          background: var(--card);
          border-radius: 16px;
          padding: 18px 26px;
          border: 1px solid var(--card-border);
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 10px;
        }
        .jee-score-main { font-family: var(--display); font-weight: 800; }
        .jee-score-num { font-size: 40px; color: var(--green); letter-spacing: -0.02em; }
        .jee-score-den { font-size: 16px; color: var(--text-soft); margin-left: 6px; font-family: var(--body); font-weight: 400; }
        .jee-score-marks { font-size: 15px; color: var(--text-soft); font-variant-numeric: tabular-nums; }
        .jee-score-marks span { color: var(--text-faint); }

        .jee-result-tag { font-size: 13px; padding: 2px 10px; border-radius: 20px; font-weight: 700; }
        .jee-result-correct { background: var(--green-bg); color: var(--green); }
        .jee-result-wrong { background: var(--danger-bg); color: var(--danger); }

        .jee-submit-test-btn {
          font-family: var(--display);
          font-weight: 800;
          font-size: 18px;
          color: #0f131c;
          background: var(--danger);
          border: none;
          border-radius: 14px;
          padding: 16px 20px;
          cursor: pointer;
          margin-top: 4px;
          transition: background 0.15s ease, transform 0.1s ease;
        }
        .jee-submit-test-btn:hover { background: #ff918a; }
        .jee-submit-test-btn:active { transform: scale(0.99); }

        .jee-answer-panel {
          margin-top: 16px;
          padding: 14px 16px;
          border-radius: 10px;
          background: var(--accent-bg);
          border-left: 4px solid var(--accent);
        }
        .jee-answer-line { font-family: var(--display); font-weight: 800; font-size: 16px; color: var(--text); margin-bottom: 4px; }
        .jee-explanation { font-size: 16px; line-height: 1.6; color: var(--text-soft); }

        .jee-loading { font-size: 16px; color: var(--text-soft); text-align: center; padding: 34px 0; }
        .jee-empty { font-size: 15px; color: var(--text-faint); text-align: left; padding: 4px 0 0; }

        .jee-chapters { margin-top: 56px; }
        .jee-chapters h2 { font-family: var(--display); font-size: 28px; font-weight: 800; letter-spacing: -0.015em; margin: 0 0 8px; color: var(--text); }
        .jee-chapters-lede { font-size: 16px; line-height: 1.6; color: var(--text-soft); margin: 0 0 22px; max-width: 36em; }
        .jee-chapter-group { margin-bottom: 22px; padding-left: 16px; border-left: 5px solid var(--sub); }
        .jee-chapter-group h3 { font-family: var(--display); font-size: 20px; font-weight: 800; color: var(--text); margin: 0 0 10px; }
        .jee-chapter-group h3 span { font-family: var(--body); font-size: 14px; font-weight: 400; color: var(--text-faint); margin-left: 8px; }
        .jee-chapter-links { display: flex; flex-wrap: wrap; gap: 8px; }
        .jee-chapter-link {
          font-size: 15px;
          color: var(--text);
          text-decoration: none;
          background: var(--card);
          border: 1px solid var(--card-border);
          border-radius: 10px;
          padding: 8px 13px;
          transition: background 0.15s ease, border-color 0.15s ease;
        }
        .jee-chapter-link:hover { background: var(--sub-bg); border-color: var(--sub); }
        .jee-chapters-all { display: inline-block; margin-top: 4px; font-weight: 700; color: var(--text); text-underline-offset: 3px; }

        .jee-about {
          margin-top: 64px;
          padding-top: 32px;
          border-top: 1px solid var(--border);
          color: var(--text-soft);
          font-size: 16px;
          line-height: 1.7;
          max-width: 44em;
        }
        .jee-about h2 { font-family: var(--display); font-size: 24px; font-weight: 800; letter-spacing: -0.01em; color: var(--text); margin: 34px 0 10px; }
        .jee-about h2:first-child { margin-top: 0; }
        .jee-about h3 { font-family: var(--display); font-size: 17px; font-weight: 800; color: var(--text); margin: 20px 0 4px; }
        .jee-about p { margin: 0 0 10px; }
        .jee-about ol, .jee-about ul { margin: 0 0 10px; padding-left: 22px; }
        .jee-about li { margin-bottom: 5px; }
        .jee-about a { color: var(--text); text-decoration-color: var(--text-faint); text-underline-offset: 3px; }
        .jee-about a:hover { text-decoration-color: var(--text); }
        .jee-about-subject h3 { margin-top: 14px; color: var(--sub); }

        @media (max-width: 640px) {
          .jee-root { padding: 28px 16px 56px; }
          .jee-title { font-size: 32px; }
          .jee-lede { font-size: 16px; }
          .jee-form { padding: 20px 16px 18px; }
          .jee-row { grid-template-columns: 1fr; }
          .jee-topic-list { grid-template-columns: 1fr; }
          .jee-subject-chips { gap: 8px; }
          .jee-chip { padding: 10px 8px 10px 10px; border-left-width: 4px; }
          .jee-chip-name { font-size: 13.5px; letter-spacing: -0.02em; }
          .jee-chip-meta { font-size: 12px; }
          .jee-card { padding: 18px 16px 16px; }
          .jee-question-text { font-size: 17px; }
          .jee-generate-row { justify-content: stretch; }
          .jee-generate-btn { width: 100%; }
        }
        @media (prefers-reduced-motion: reduce) {
          .jee-root * { transition: none !important; }
        }
`}</style>

      <div className="jee-shell">
        <h1 className="jee-title">JEE Main free chapter-wise mock test</h1>
        <p className="jee-lede">
          Pick the chapters you want to revise, choose a difficulty, and sit a paper marked +4 for a
          right answer and −1 for a wrong one.
        </p>

        <div className="jee-form">
          <div className="jee-field-block">
            <label>Subjects</label>
            <div className="jee-subject-chips">
              {SUBJECTS.map((s) => (
                <button
                  type="button"
                  key={s}
                  data-subject={s}
                  aria-pressed={selectedSubjects.includes(s)}
                  className={"jee-chip" + (selectedSubjects.includes(s) ? " active" : "")}
                  onClick={() => toggleSubject(s)}
                >
                  <span className="jee-chip-name">{s}</span>
                  <span className="jee-chip-meta">
                    {selectedSubjects.includes(s)
                      ? `${(selectedTopics[s] || []).length} of ${SUBJECT_TOPICS[s].length} chapters`
                      : `${SUBJECT_TOPICS[s].length} chapters`}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {selectedSubjects.map((subj) => {
            const topics = selectedTopics[subj] || [];
            const allTopics = SUBJECT_TOPICS[subj];
            const isOpen = openTopicPanel === subj;
            return (
              <div className="jee-topic-panel" data-subject={subj} key={subj}>
                <button
                  type="button"
                  className="jee-topic-panel-head"
                  onClick={() => setOpenTopicPanel(isOpen ? null : subj)}
                >
                  <span>{subj} chapters</span>
                  <span className="jee-topic-count">
                    {topics.length} / {allTopics.length} selected {isOpen ? "▲" : "▼"}
                  </span>
                </button>
                {isOpen && (
                  <div className="jee-topic-body">
                    <div className="jee-topic-actions">
                      <button type="button" className="jee-link-btn" onClick={() => selectAllTopics(subj)}>Select all</button>
                      <button type="button" className="jee-link-btn" onClick={() => clearTopics(subj)}>Clear</button>
                    </div>
                    <div className="jee-topic-list">
                      {allTopics.map((t) => (
                        <label className="jee-topic-item" key={t}>
                          <input
                            type="checkbox"
                            checked={topics.includes(t)}
                            onChange={() => toggleTopic(subj, t)}
                          />
                          <span>{t}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          <div className="jee-row">
            <div className="jee-field">
              <label>Difficulty</label>
              <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                {DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div className="jee-field">
              <label>Questions per subject</label>
              <input
                type="number"
                min={1}
                max={25}
                value={questionsPerSubject}
                onChange={(e) => setQuestionsPerSubject(e.target.value === "" ? "" : Number(e.target.value))}
                onKeyDown={(e) => { if (e.key === "Enter") handleGenerate(); }}
              />
            </div>
          </div>

          <div className="jee-generate-row">
            <span className="jee-total-hint">
              {selectedSubjects.length > 0 && questionsPerSubject
                ? `Total: ${totalQuestions} questions across ${selectedSubjects.length} subject${selectedSubjects.length > 1 ? "s" : ""}`
                : ""}
            </span>
            <button className="jee-generate-btn" onClick={handleGenerate} disabled={loading}>
              {loading ? "Setting the paper…" : "Generate exam"}
            </button>
          </div>
          {error && <div className="jee-error">{error}</div>}
          {notice && <div className="jee-notice">{notice}</div>}
        </div>

        <div ref={resultsRef} className="jee-results">
          {loading && <div className="jee-loading">Drawing up questions from past JEE Main patterns…</div>}

          {!loading && questions.length === 0 && (
            <div className="jee-empty">Choose your subjects and chapters, then generate your first paper.</div>
          )}

          {!loading && questions.length > 0 && (
            <div className="jee-toolbar">
              <span className="jee-attempted">
                {submitted ? "Test submitted" : `${attemptedCount} / ${questions.length} attempted`}
              </span>
              <div className="jee-toolbar-actions">
                <button className="jee-secondary-btn" onClick={downloadPdf}>Download Question Paper (PDF)</button>
                {submitted && (
                  <button className="jee-secondary-btn" onClick={handleRetake}>Retake</button>
                )}
              </div>
            </div>
          )}

          {!loading && submitted && questions.length > 0 && (
            <div className="jee-score-panel">
              <div className="jee-score-main">
                <span className="jee-score-num">{correctCount}</span>
                <span className="jee-score-den">/ {questions.length} correct</span>
              </div>
              <div className="jee-score-marks">Marks: {totalMarks} <span>(+4 / −1 scheme, unattempted = 0)</span></div>
            </div>
          )}

          {!loading && sections.length > 1 && (
            <div className="jee-tabs" ref={tabsRef} role="tablist">
              {sections.map((sec) => {
                const answered = sec.items.filter(isAttempted).length;
                const secMarks = sec.items.reduce(
                  (sum, q) => (isAttempted(q) ? sum + (isCorrect(q) ? 4 : -1) : sum),
                  0
                );
                const isActive = sec.subject === activeTab;
                return (
                  <button
                    key={sec.subject}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    data-subject={sec.subject}
                    className={"jee-tab" + (isActive ? " active" : "")}
                    onClick={() => switchTab(sec.subject)}
                  >
                    <span className="jee-tab-name">{sec.subject}</span>
                    <span className="jee-tab-meta">
                      {submitted ? `${secMarks} marks` : `${answered}/${sec.items.length}`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {!loading && questions.length > 0 && (() => {
            const activeIdx = Math.max(0, sections.findIndex((s) => s.subject === activeTab));
            const sec = sections[activeIdx];
            let qNum = sections.slice(0, activeIdx).reduce((n, s) => n + s.items.length, 0);
            return (
              <div className="jee-section" key={sec.subject}>
                {sec.items.map((q) => {
                  qNum += 1;
                  const tagClass =
                    q.difficultyTag === "Easy" ? "jee-tag-easy" :
                    q.difficultyTag === "Hard" ? "jee-tag-hard" : "jee-tag-medium";
                  const userChoice = selected[q.id];
                  const userNumeric = numericInput[q.id] ?? "";
                  const correct = submitted ? isCorrect(q) : null;

                  return (
                    <div className="jee-card" data-subject={q.subject} key={q.id}>
                      <div className="jee-card-head">
                        <span className="jee-qnum">Q{qNum}</span>
                        <span className={`jee-tag ${tagClass}`}>{q.difficultyTag || "Medium"}</span>
                        {q.origin === "pyq" && (
                          <span className="jee-tag jee-tag-pyq">
                            PYQ{sourceLabel(q.source) ? ` \u00b7 ${sourceLabel(q.source)}` : ""}
                          </span>
                        )}
                        {hasPyq && q.origin !== "pyq" && <span className="jee-tag jee-tag-ai">AI</span>}
                        {submitted && (
                          <span className={`jee-result-tag ${correct ? "jee-result-correct" : "jee-result-wrong"}`}>
                            {correct ? "Correct" : "Incorrect"}
                          </span>
                        )}
                        <span className="jee-marks">+4 / −1</span>
                      </div>
                      <p className="jee-question-text">{q.question}</p>

                      {q.type === "mcq" && Array.isArray(q.options) && (
                        <div className="jee-options">
                          {q.options.map((opt, idx) => {
                            const letter = String.fromCharCode(65 + idx);
                            let bubbleClass = "jee-bubble";
                            if (submitted) {
                              if (idx === q.correctIndex) bubbleClass += " correct";
                              else if (idx === userChoice) bubbleClass += " wrong";
                            } else if (idx === userChoice) {
                              bubbleClass += " filled";
                            }
                            return (
                              <div className="jee-option" key={idx} onClick={() => selectMcq(q.id, idx)}>
                                <span className={bubbleClass}>{letter}</span>
                                <span className="jee-option-text">{opt}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {q.type === "numerical" && (
                        <div className="jee-numeric-row">
                          <span className="jee-numeric-label">Answer</span>
                          <input
                            className={
                              "jee-numeric-input" +
                              (submitted ? (correct ? " correct" : " wrong") : "")
                            }
                            type="text"
                            inputMode="decimal"
                            value={userNumeric}
                            disabled={submitted}
                            onChange={(e) => setNumericInput((n) => ({ ...n, [q.id]: e.target.value }))}
                            placeholder="—"
                          />
                        </div>
                      )}

                      {!submitted && (
                        <div className="jee-card-foot">
                          <button
                            type="button"
                            className="jee-clear-btn"
                            disabled={!isAttempted(q)}
                            onClick={() => clearAnswer(q.id)}
                          >
                            Reset answer
                          </button>
                        </div>
                      )}

                      {submitted && (
                        <div className="jee-answer-panel">
                          <div className="jee-answer-line">
                            {q.type === "mcq"
                              ? `Correct: (${String.fromCharCode(65 + q.correctIndex)})`
                              : `Correct: ${q.correctValue}`}
                          </div>
                          <div className="jee-explanation">{q.explanation}</div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {sections.length > 1 && (
                  <div className="jee-tab-nav">
                    {activeIdx > 0 ? (
                      <button type="button" className="jee-secondary-btn" onClick={() => switchTab(sections[activeIdx - 1].subject)}>
                        ← {sections[activeIdx - 1].subject}
                      </button>
                    ) : <span />}
                    {activeIdx < sections.length - 1 ? (
                      <button type="button" className="jee-secondary-btn" onClick={() => switchTab(sections[activeIdx + 1].subject)}>
                        {sections[activeIdx + 1].subject} →
                      </button>
                    ) : <span />}
                  </div>
                )}
              </div>
            );
          })()}

          {!loading && !submitted && questions.length > 0 && (
            <button className="jee-submit-test-btn" onClick={handleSubmitTest}>
              Submit Test
            </button>
          )}
        </div>

        <section className="jee-chapters" aria-labelledby="chapters-title">
          <h2 id="chapters-title">Practise one chapter at a time</h2>
          <p className="jee-chapters-lede">
            Open a chapter for key points, sample questions with solutions, and a ready-made practice paper.
          </p>
          {SUBJECTS.map((subj) => (
            <div className="jee-chapter-group" data-subject={subj} key={subj}>
              <h3>{subj} <span>{SUBJECT_TOPICS[subj].length} chapters</span></h3>
              <div className="jee-chapter-links">
                {SUBJECT_TOPICS[subj].map((t) => (
                  <a className="jee-chapter-link" href={`/jee-main/${chapterSlug(subj, t)}/`} key={t}>{t}</a>
                ))}
              </div>
            </div>
          ))}
          <a className="jee-chapters-all" href="/jee-main/">See all chapters on one page</a>
        </section>

        <section className="jee-about" aria-labelledby="about-title">
          <h2 id="about-title">What is this JEE Main mock test?</h2>
          <p>
            This is a free chapter-wise JEE Main mock test and practice question generator. Choose Physics,
            Chemistry or Mathematics, pick the topics you want to revise, set a difficulty,
            and it writes a fresh practice paper in the style of JEE Main, with both
            multiple-choice and numerical-answer questions.
          </p>

          <h2>How it works</h2>
          <ol>
            <li>Select one or more subjects, then tick the topics from the JEE Main syllabus.</li>
            <li>Choose a difficulty and how many questions you want per subject, up to 25.</li>
            <li>Attempt the paper, switching between subject tabs as you go.</li>
            <li>Submit to see your score with +4 / -1 marking, the correct answers and a short explanation for every question.</li>
          </ol>

          <h2>Features</h2>
          <ul>
            <li>Full-length mock papers: up to 25 questions in each of Physics, Chemistry and Mathematics (75 in total).</li>
            <li>Single-correct MCQs and numerical-answer questions, tagged Easy, Medium or Hard.</li>
            <li>Answers and explanations stay hidden until you submit the test.</li>
            <li>Download the question paper with its answer key as a PDF.</li>
            <li>Free to use, with no sign-up.</li>
          </ul>

          <h2>JEE Main topics you can practise</h2>
          {SUBJECTS.map((subj) => (
            <div key={subj} data-subject={subj} className="jee-about-subject">
              <h3>{subj}</h3>
              <p>{SUBJECT_TOPICS[subj].join(" \u00b7 ")}</p>
            </div>
          ))}

          <h2>Frequently asked questions</h2>
          <h3>Is this JEE Main mock test free?</h3>
          <p>Yes. You can generate and attempt practice papers without paying or creating an account.</p>
          <h3>Are these the real previous year JEE Main questions?</h3>
          <p>
            No. The questions are written by an AI model to follow the style and difficulty of
            past JEE Main papers, so they are new questions and not copies of real ones.
          </p>
          <h3>Can the answers be wrong?</h3>
          <p>
            Occasionally. AI-written questions can contain mistakes, so cross-check anything
            that looks doubtful with your textbook or teacher before relying on it.
          </p>
          <h3>How many questions can I generate?</h3>
          <p>
            Up to 25 per subject. Selecting all three subjects at 25 each gives a 75-question
            paper, the same size as a JEE Main paper.
          </p>
          <h3>Can I save the paper?</h3>
          <p>Yes. Use the Download Question Paper button to get a PDF with the answer key on the last pages.</p>
        </section>
      </div>
    </div>
  );
}
